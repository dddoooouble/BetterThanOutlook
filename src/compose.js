// Read draft text from a pipe so it never appears in the process arguments.
ObjC.import("Foundation");
function run() {
  const bytes = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  const p = JSON.parse(
    ObjC.unwrap(
      $.NSString.alloc.initWithDataEncoding(bytes, $.NSUTF8StringEncoding),
    ),
  );
  const mail = Application("Mail");
  const draft = mail.OutgoingMessage({
    subject: p.subject,
    content: p.body + "\n",
    visible: true,
  });
  mail.outgoingMessages.push(draft);
  for (const address of p.to)
    draft.toRecipients.push(mail.ToRecipient({ address }));
  for (const address of p.cc)
    draft.ccRecipients.push(mail.CcRecipient({ address }));
  mail.activate();
  return "true";
}
