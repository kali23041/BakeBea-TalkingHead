#import <Foundation/Foundation.h>
#import <Vision/Vision.h>
#import <CoreImage/CoreImage.h>

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 3) return 2;
        NSURL *source = [NSURL fileURLWithPath:@(argv[1])];
        NSURL *output = [NSURL fileURLWithPath:@(argv[2])];
        VNGeneratePersonSegmentationRequest *request = [VNGeneratePersonSegmentationRequest new];
        request.qualityLevel = VNGeneratePersonSegmentationRequestQualityLevelAccurate;
        request.outputPixelFormat = kCVPixelFormatType_OneComponent8;
        VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithURL:source options:@{}];
        NSError *error = nil;
        if (![handler performRequests:@[request] error:&error] || !request.results.count) {
            NSLog(@"Person mask unavailable: %@", error);
            return 1;
        }
        CIImage *mask = [CIImage imageWithCVPixelBuffer:request.results.firstObject.pixelBuffer];
        CIContext *context = [CIContext contextWithOptions:@{kCIContextWorkingColorSpace:[NSNull null]}];
        CGColorSpaceRef gray = CGColorSpaceCreateDeviceGray();
        BOOL ok = [context writePNGRepresentationOfImage:mask toURL:output format:kCIFormatL8 colorSpace:gray options:@{} error:&error];
        CGColorSpaceRelease(gray);
        if (!ok) NSLog(@"Unable to save mask: %@", error);
        return ok ? 0 : 1;
    }
}
