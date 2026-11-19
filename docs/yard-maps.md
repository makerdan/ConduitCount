# Yard maps

Yard owners and managers can configure the selected Yard from **Yard settings → Yard map sources**. A private Yard belongs to its account; shared Yard access follows existing membership. An uploaded site map and a Google satellite view can coexist. Use images you own or have permission to use, never screenshots of Google imagery.

In a count or saved-session review, open **Yard map** and select a source. A saved pin keeps the session, material, count location and source version it was created on. Adding the first pin binds that source version to the session, and completing a session preserves its available sources. Replacing a Yard default does not move existing pins or change completed sessions. Map pins never change inventory quantities.

## Turn on Google satellite maps

1. In the Google Cloud project used for Maps, [enable the Maps JavaScript API and billing](https://developers.google.com/maps/documentation/javascript/usage-and-billing).
2. [Create and restrict a browser key](https://developers.google.com/maps/documentation/javascript/get-api-key). Use **Websites** restrictions covering only the app origins that should render the map (including the intended development preview or custom domain) and an API restriction for **Maps JavaScript API**. Use a separate key per environment when practical. The browser must see the key; do not reuse a server key. Apply map-load quotas or billing alerts appropriate to expected usage.
3. Set the restricted key as `VITE_GOOGLE_MAPS_API_KEY` in the appropriate workspace Secrets environment, then restart the development web workflow or rebuild the web bundle for the intended environment. With no key, uploaded maps still work and a manager can save the Yard's satellite viewport for later.
4. Save the Yard's starting latitude, longitude and zoom. In the Google view, **Center on my location** asks the browser for one reading and pans the map. It needs HTTPS (or localhost) and location permission. If an embedded preview blocks browser location, open the preview directly. The app does not save or track the reading and does not create a pin from it. A material pin is saved only after an explicit pin action.

Google renders the map and its attribution directly. Do not obscure that attribution or capture, proxy or cache Google imagery. The web app links to its public Maps terms and privacy pages, which in turn link to Google's terms and privacy policy. See [Maps JavaScript API policies](https://developers.google.com/maps/documentation/javascript/policies).

## Uploaded map storage

Map images reuse the app's private object store. A short-lived upload grant points to a staging object, not the image shown to crews. Finalization checks the submitted object and copies a single storage generation to a protected, immutable source path. The existing signer limits the URL to one staging path and a 15-minute PUT, but does not enforce a byte limit at the object store. The server enforces the exact declared size and 10 MB limit before approval. A bucket lifecycle rule can remove expired staging objects under the private `yard-map-staging/` prefix; never apply such a rule to the `yard-map-images/` prefix, which can still be referenced by saved sessions.
