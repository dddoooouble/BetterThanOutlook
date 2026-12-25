on run argv
 set aid to item 1 of argv
 set idx to item 2 of argv as integer
 set mid to item 3 of argv as integer
 tell application "/System/Applications/Mail.app"
  set acc to first account whose id is aid
  set boxRef to mailbox "INBOX" of acc
  set msgRef to message idx of boxRef
  if (id of msgRef) is not mid then error "Message moved"
  set bodyText to content of msgRef as text
  if (id of msgRef) is not mid then error "Message moved"
 end tell
 if (length of bodyText) > 80000 then set bodyText to text 1 thru 80000 of bodyText
 return bodyText
end run
