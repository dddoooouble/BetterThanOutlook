#import <Foundation/Foundation.h>
#import <ImageIO/ImageIO.h>
#include <string.h>

static size_t iconRepresentation(CGImageSourceRef source) {
    CFStringRef type = CGImageSourceGetType(source);
    if (!type || (!CFEqual(type, CFSTR("com.apple.icns")) &&
                  !CFEqual(type, CFSTR("com.microsoft.ico")))) return 0;

    size_t best = 0;
    NSUInteger bestSize = 0;
    size_t count = CGImageSourceGetCount(source);
    for (size_t i = 0; i < count; ++i) {
        NSDictionary *info = CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source, i, NULL));
        NSUInteger edge = [info[(__bridge NSString *)kCGImagePropertyPixelWidth] unsignedIntegerValue];
        if (edge > bestSize) {
            bestSize = edge;
            best = i;
        }
    }
    return best;
}

char *relay_icon_thumbnail(const unsigned char *bytes, size_t length) {
    @autoreleasepool {
        NSData *input = [NSData dataWithBytesNoCopy:(void *)bytes length:length freeWhenDone:NO];
        CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef)input, NULL);
        if (!source) return NULL;

        NSDictionary *options = @{
            (__bridge NSString *)kCGImageSourceCreateThumbnailFromImageAlways: @YES,
            (__bridge NSString *)kCGImageSourceCreateThumbnailWithTransform: @YES,
            (__bridge NSString *)kCGImageSourceThumbnailMaxPixelSize: @1024,
        };
        CGImageRef image = CGImageSourceCreateThumbnailAtIndex(
            source, iconRepresentation(source), (__bridge CFDictionaryRef)options);
        CFRelease(source);
        if (!image) return NULL;

        NSMutableData *png = [NSMutableData data];
        CGImageDestinationRef destination = CGImageDestinationCreateWithData(
            (__bridge CFMutableDataRef)png, CFSTR("public.png"), 1, NULL);
        if (!destination) {
            CGImageRelease(image);
            return NULL;
        }
        CGImageDestinationAddImage(destination, image, NULL);
        BOOL encoded = CGImageDestinationFinalize(destination);
        CFRelease(destination);
        CGImageRelease(image);
        if (!encoded) return NULL;
        return strdup([png base64EncodedStringWithOptions:0].UTF8String);
    }
}
