use framework "Foundation"
use scripting additions
on run argv
 set knownIDs to item 5 of argv
 set aid to item 1 of argv
 set firstIndex to (item 2 of argv as integer) + 1
 set lastIndex to firstIndex + (item 3 of argv as integer) - 1
 set epoch to (current application's NSDate's dateWithTimeIntervalSince1970:0) as date
 set results to current application's NSMutableArray's array()
 tell application "/System/Applications/Mail.app"
  set acc to first account whose id is aid
  set boxRef to mailbox "INBOX" of acc
  if item 4 of argv is "yes" then
   try
    synchronize with acc
   end try
  end if
  set totalCount to count of messages of boxRef
  if totalCount < firstIndex then error "No messages in requested range"
  if totalCount < lastIndex then set lastIndex to totalCount
  tell boxRef
   set mids to id of messages firstIndex thru lastIndex
   set savedTID to AppleScript's text item delimiters
   set AppleScript's text item delimiters to ","
   set unchangedIDs to ((mids as text) is knownIDs)
   set AppleScript's text item delimiters to savedTID
   if not unchangedIDs then
   set namesList to sender of messages firstIndex thru lastIndex
   set titles to subject of messages firstIndex thru lastIndex
   set datesList to date received of messages firstIndex thru lastIndex
   end if
   set readsList to read status of messages firstIndex thru lastIndex
   set stars to flagged status of messages firstIndex thru lastIndex
   if mids is not (id of messages firstIndex thru lastIndex) then error "Inbox changed"
  end tell
 end tell
 repeat with i from 1 to count of mids
  set rowData to current application's NSMutableDictionary's dictionary()
  if not unchangedIDs then
  set receivedAt to ((item i of datesList) - epoch) * 1000.0
  rowData's setObject:(item i of namesList as text) forKey:"source"
  rowData's setObject:(item i of titles as text) forKey:"title"
  rowData's setObject:receivedAt forKey:"start"
  else
   rowData's setObject:true forKey:"partial"
  end if
  rowData's setObject:(aid & "|" & (item i of mids as text)) forKey:"id"
  rowData's setObject:"inbox" forKey:"folder"
  rowData's setObject:(item i of readsList) forKey:"done"
  rowData's setObject:(item i of stars) forKey:"star"
  (results's addObject:rowData)
 end repeat
 set payload to current application's NSMutableDictionary's dictionary()
 payload's setObject:results forKey:"rows"
 payload's setObject:totalCount forKey:"total"
 set encoded to current application's NSJSONSerialization's dataWithJSONObject:payload options:0 |error|:(missing value)
 return (current application's NSString's alloc()'s initWithData:encoded encoding:4) as text
end run
