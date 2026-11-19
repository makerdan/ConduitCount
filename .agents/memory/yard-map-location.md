---
name: Yard map location
description: Product boundary and preview constraints for centering Google satellite maps on a device location.
---

A crew member can opt into one device location reading to center the Google satellite map. Do not treat that permission as permission to track the crew, create a pin, or save their position.

**Why:** The request was to help crews get oriented on the satellite view. A saved material pin is a separate, intentional action.

**How to apply:** Check a real mobile HTTPS app origin when diagnosing GPS issues. An embedded preview may block geolocation through browser permissions even when the directly opened preview works. Never probe browser location on load to test availability.
