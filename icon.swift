import AppKit
let image=NSImage(size:NSSize(width:512,height:512))
image.lockFocus()
let rect=NSRect(x:36,y:36,width:440,height:440)
NSGradient(starting:NSColor(red:0.17,green:0.12,blue:0.35,alpha:1),ending:NSColor(red:0.02,green:0.05,blue:0.12,alpha:1))!.draw(in:NSBezierPath(roundedRect:rect,xRadius:100,yRadius:100),angle:90)
for (x,c) in [(220,NSColor.systemPurple),(290,NSColor.cyan)]{
let p=NSBezierPath();p.move(to:NSPoint(x:x,y:398));for (a,b) in [(125,256),(0,114),(-125,256)]{p.line(to:NSPoint(x:x+a,y:b))};p.close();p.lineWidth=24;p.lineJoinStyle = .round;c.setStroke();p.stroke()
}
image.unlockFocus()
let output = CommandLine.arguments.dropFirst().first ?? "icons/icon.png"
try NSBitmapImageRep(data:image.tiffRepresentation!)!.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:output))
