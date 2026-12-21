// Binovar Recorder — mic-watch (macOS 14.2+)
// Prints, whenever it changes, which processes are using audio input:
//   "pid|bundle.id,pid|bundle.id"   (an empty line = nobody)
// Build: swiftc -O mic-watch.swift -o mic-watch
import CoreAudio
import Foundation

func address(_ sel: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress(mSelector: sel, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
}

func objectList(_ obj: AudioObjectID, _ sel: AudioObjectPropertySelector) -> [AudioObjectID] {
    var addr = address(sel)
    var size: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(obj, &addr, 0, nil, &size) == noErr, size > 0 else { return [] }
    var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
    guard AudioObjectGetPropertyData(obj, &addr, 0, nil, &size, &ids) == noErr else { return [] }
    return ids
}

func uint32(_ obj: AudioObjectID, _ sel: AudioObjectPropertySelector) -> UInt32 {
    var addr = address(sel)
    var value: UInt32 = 0
    var size = UInt32(MemoryLayout<UInt32>.size)
    guard AudioObjectGetPropertyData(obj, &addr, 0, nil, &size, &value) == noErr else { return 0 }
    return value
}

func pid(_ obj: AudioObjectID) -> pid_t {
    var addr = address(kAudioProcessPropertyPID)
    var value: pid_t = 0
    var size = UInt32(MemoryLayout<pid_t>.size)
    guard AudioObjectGetPropertyData(obj, &addr, 0, nil, &size, &value) == noErr else { return 0 }
    return value
}

func bundleID(_ obj: AudioObjectID) -> String {
    var addr = address(kAudioProcessPropertyBundleID)
    var value: Unmanaged<CFString>? = nil
    var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
    guard AudioObjectGetPropertyData(obj, &addr, 0, nil, &size, &value) == noErr, let s = value else { return "" }
    return s.takeRetainedValue() as String
}

setvbuf(stdout, nil, _IOLBF, 0)
var last: String? = nil
while true {
    var items: [String] = []
    for p in objectList(AudioObjectID(kAudioObjectSystemObject), kAudioHardwarePropertyProcessObjectList) {
        if uint32(p, kAudioProcessPropertyIsRunningInput) != 0 {
            items.append("\(pid(p))|\(bundleID(p))")
        }
    }
    let line = items.sorted().joined(separator: ",")
    if line != last {
        print(line)
        last = line
    }
    Thread.sleep(forTimeInterval: 2)
}
