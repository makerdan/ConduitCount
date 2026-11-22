---
name: Yard map location
description: Product boundary and preview constraints for centering Google satellite maps on a device location.
---

A crew member can opt into one device location reading to center the Google satellite map. Do not treat that permission as permission to track the crew, create a pin, or save their position.

**Why:** The request was to help crews get oriented on the satellite view. A saved material pin is a separate, intentional action.

**How to apply:** Check a real mobile HTTPS app origin when diagnosing GPS issues. An embedded preview may block geolocation through browser permissions even when the directly opened preview works. Never probe browser location on load to test availability.

Photo-assisted pins follow a separate consent boundary: the native camera picker does not report shutter timing, so an opted-in device reading after picker return is approximate current location, not camera GPS. Gallery photos can use only the original file’s embedded GPS.

**Why:** A phone’s location does not identify the pile, and today’s device position may have no connection to a gallery image. Opening a satellite draft discloses viewport information to Google even before the crew chooses to save a material pin.

**How to apply:** Keep the suggestion transient and tied to the verified saved photo and original count location. Label its source, and require explicit confirmation of the final position before writing a pin.
