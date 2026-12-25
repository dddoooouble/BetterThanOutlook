#import <EventKit/EventKit.h>
#import <AppKit/AppKit.h>
static NSString *sourceColor(EKCalendar *c){
 NSColor *rgb=[c.color colorUsingColorSpace:NSColorSpace.sRGBColorSpace];
 if(!rgb)return @"#5cf5ef";
 return [NSString stringWithFormat:@"#%02X%02X%02X",(unsigned)lround(rgb.redComponent*255),(unsigned)lround(rgb.greenComponent*255),(unsigned)lround(rgb.blueComponent*255)];
}
static BOOL optionalCalendar(EKCalendar *c){
 if(c.isSubscribed||c.type==EKCalendarTypeSubscription)return YES;
 return [c.title rangeOfString:@"holiday|節日|節假日|國定假|假日|节日|节假日|祝日|公眾假期|公众假期" options:NSRegularExpressionSearch|NSCaseInsensitiveSearch].location!=NSNotFound;
}
static NSDate *date(NSNumber *n){return [NSDate dateWithTimeIntervalSince1970:n.doubleValue/1000];}
// Serialization is per entity, so a slow reminder lookup cannot block calendar reads.
static id execute(NSDictionary *p,EKEventStore *s){
 CFAbsoluteTime begin=CFAbsoluteTimeGetCurrent();
 BOOL task=[p[@"kind"] isEqual:@"task"];

 dispatch_semaphore_t gate=dispatch_semaphore_create(0);
 __block BOOL ok=NO;
 void (^reply)(BOOL,NSError*)=^(BOOL grant,NSError *err){(void)err;ok=grant;dispatch_semaphore_signal(gate);};
 EKAuthorizationStatus status=[EKEventStore authorizationStatusForEntityType:task?EKEntityTypeReminder:EKEntityTypeEvent];
 if(status!=EKAuthorizationStatusFullAccess){
 if(status==EKAuthorizationStatusDenied||status==EKAuthorizationStatusRestricted)return @"請在系統設定 → 隱私權與安全性允許完整取用";
 dispatch_async(dispatch_get_main_queue(),^{
 if(task)[s requestFullAccessToRemindersWithCompletion:reply];
 else [s requestFullAccessToEventsWithCompletion:reply];
 });
 if(dispatch_semaphore_wait(gate,dispatch_time(DISPATCH_TIME_NOW,15LL*NSEC_PER_SEC)))return @"等待 macOS 授權中，允許後請按重新同步";
 if(!ok)return @"請在系統設定 → 隱私權與安全性允許完整取用";
 }
 CFAbsoluteTime authorized=CFAbsoluteTimeGetCurrent();
 NSCalendar *cal=[NSCalendar currentCalendar];
 NSString *op=p[@"op"];
 if([op isEqual:@"list"]){
 NSMutableArray *sources=[NSMutableArray array];
 NSMutableArray *selected=[NSMutableArray array];
 NSArray *allowed=p[@"calendarIds"];
 EKCalendar *preferred=task?s.defaultCalendarForNewReminders:s.defaultCalendarForNewEvents;
 for(EKCalendar *c in [s calendarsForEntityType:task?EKEntityTypeReminder:EKEntityTypeEvent]){
 BOOL optional=!task&&optionalCalendar(c);
 BOOL visible=task||(allowed?[allowed containsObject:c.calendarIdentifier]:(!optional&&![p[@"excluded"] containsObject:c.calendarIdentifier]));
 if(visible)[selected addObject:c];
 [sources addObject:@{@"visible":@(visible),@"optional":@(optional),@"color":sourceColor(c),@"id":c.calendarIdentifier,@"name":c.title?:@"",@"account":c.source.title?:@"",@"write":@(c.allowsContentModifications),@"preferred":@([preferred.calendarIdentifier isEqual:c.calendarIdentifier])}];
 }
 __block NSArray *items;
 if(task){
 [s fetchRemindersMatchingPredicate:[s predicateForRemindersInCalendars:nil] completion:^(NSArray *a){items=a;dispatch_semaphore_signal(gate);}];
 if(dispatch_semaphore_wait(gate,dispatch_time(DISPATCH_TIME_NOW,30LL*NSEC_PER_SEC))||!items)return @"讀取提醒逾時";
 }else items=selected.count?[s eventsMatchingPredicate:[s predicateForEventsWithStartDate:date(p[@"start"]) endDate:date(p[@"end"]) calendars:selected]]:@[];
 NSMutableArray *rows=[NSMutableArray array];
 for(EKCalendarItem *x in items){
 EKReminder *r=(EKReminder*)x; EKEvent *e=(EKEvent*)x;
 NSDate *d=task?(r.dueDateComponents?[cal dateFromComponents:r.dueDateComponents]:nil):e.startDate;
 [rows addObject:@{@"id":x.calendarItemIdentifier?:@"",@"title":x.title?:@"",@"notes":x.notes?:@"",@"source":x.calendar.title?:@"",@"start":@(llround(d.timeIntervalSince1970*1000)),@"end":@(task?0:llround(e.endDate.timeIntervalSince1970*1000)),@"done":@(task&&r.isCompleted),@"all":@(!task&&e.allDay),@"external":x.calendarItemExternalIdentifier?:@"",@"priority":@(task?r.priority:0),@"sourceId":x.calendar.calendarIdentifier,@"version":@(llround(x.lastModifiedDate.timeIntervalSince1970*1000)),@"readonly":@(!x.calendar.allowsContentModifications),@"dateOnly":@(task&&d&&r.dueDateComponents.hour==NSDateComponentUndefined),@"locked":@(!x.calendar.allowsContentModifications||x.hasRecurrenceRules||(!task&&e.hasAttendees))}];
 }return @{@"rows":rows,@"sources":sources,@"authMs":@(llround((authorized-begin)*1000)),@"queryMs":@(llround((CFAbsoluteTimeGetCurrent()-authorized)*1000))};
 }
 BOOL fresh=!p[@"id"];
 EKCalendarItem *x=fresh?(task?(EKCalendarItem*)[EKReminder reminderWithEventStore:s]:[EKEvent eventWithEventStore:s]):[s calendarItemWithIdentifier:p[@"id"]];
 if(!x||![x isKindOfClass:task?EKReminder.class:EKEvent.class])return @"項目已變動，請重新整理";
 if(!fresh){
 if(!x.calendar.allowsContentModifications)return @"來源是唯讀";
 if(p[@"version"]&&[p[@"version"] longLongValue]!=llround(x.lastModifiedDate.timeIntervalSince1970*1000))return @"Apple 端已更新，請重新整理後再編輯";
 }
 if([op isEqual:@"save"]){
 EKCalendar *target=[s calendarWithIdentifier:p[@"sourceId"]];
 EKEntityMask mask=task?EKEntityMaskReminder:EKEntityMaskEvent;
 if(!target.allowsContentModifications||!(target.allowedEntityTypes&mask))return @"請選擇可寫入的行事曆或提醒清單";
 if(fresh||![target.calendarIdentifier isEqual:x.calendar.calendarIdentifier])x.calendar=target;
 }
 EKReminder *r=(EKReminder*)x; EKEvent *e=(EKEvent*)x;
 if(task&&[op isEqual:@"done"])r.completed=[p[@"value"] boolValue];
 else{
 if(!fresh&&(x.hasRecurrenceRules||(!task&&e.hasAttendees)))return @"請在 Apple 行事曆編輯";
 x.title=p[@"title"]; x.notes=p[@"notes"];
 if(task){
 NSCalendarUnit units=NSCalendarUnitYear|NSCalendarUnitMonth|NSCalendarUnitDay;
 if(![p[@"dateOnly"] boolValue])units|=NSCalendarUnitHour|NSCalendarUnitMinute;
 r.dueDateComponents=[p[@"undated"] boolValue]?nil:[cal components:units fromDate:date(p[@"start"])];
 }
 else{e.allDay=[p[@"all"] boolValue];e.startDate=date(p[@"start"]);e.endDate=date(p[@"end"]);}
 }
 NSError *err=nil;
 BOOL saved=task?[s saveReminder:r commit:YES error:&err]:[s saveEvent:e span:EKSpanThisEvent commit:YES error:&err];
 return saved?@YES:(err.localizedDescription?:@"儲存失敗");
}
char *relay(const char *raw){@autoreleasepool{
 @try{
 NSDictionary *p=[NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:raw length:strlen(raw)] options:0 error:nil];
 static NSObject *locks[2];
 static EKEventStore *stores[2];
 static dispatch_once_t once;
 dispatch_once(&once,^{locks[0]=[NSObject new];locks[1]=[NSObject new];});
 NSUInteger i=[p[@"kind"] isEqual:@"task"]?1:0;
 id result;
 @synchronized(locks[i]){
 if(!stores[i])stores[i]=[EKEventStore new];
 // Reset cached objects before a read or conflict check, while reusing the store connection.
 else [stores[i] reset];
 result=execute(p,stores[i]);
 if([result isKindOfClass:NSString.class])stores[i]=nil;
 }
 NSData *out=[NSJSONSerialization dataWithJSONObject:result options:NSJSONWritingFragmentsAllowed error:nil];
 return strdup([[[NSString alloc]initWithData:out encoding:NSUTF8StringEncoding] UTF8String]?:"null");
 }@catch(NSException *e){return strdup("null");}
}}
