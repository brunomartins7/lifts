#!/bin/zsh
# Build the shipping app and put it on the iPhone.
# The phone must be unlocked and on the same Wi-Fi (or plugged in), or
# devicectl cannot see it: "unable to locate a device matching...".
set -e
here=${0:A:h}
dev=${1:-255EDFBA-64A0-5987-82EE-FC52FA8BE2B3}   # Bruno's iPhone
out=${TMPDIR:-/tmp}/lifts-build
xcodebuild -project "$here/BrunianLifts.xcodeproj" -scheme BrunianLifts \
  -configuration Release -destination 'generic/platform=iOS' \
  -derivedDataPath "$out" -allowProvisioningUpdates build >/dev/null
xcrun devicectl device install app --device "$dev" \
  "$out/Build/Products/Release-iphoneos/BrunianLifts.app" >/dev/null
echo "Installed. Open Brunian Lifts on the phone."
