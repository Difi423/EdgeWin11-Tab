# Privacy Policy for Win11 Tab

**Last updated:** December 12, 2026

Win11 Tab ("the Extension") respects your privacy and is designed to operate entirely locally inside your browser.

## 1. Data Collection and Storage
The Extension does **not** collect, transmit, sell, or share any personal data, browsing history, or telemetry with the developer or any third party.

All user data — including pinned site shortcuts, folder structures, interface settings, uploaded wallpapers, and cached website favicons — is stored strictly locally on your device using `chrome.storage.local` and browser `localStorage`.

## 2. Permissions Usage
- **`storage`:** Saves your custom layout, settings, wallpaper, and cached icons locally on your device.
- **`tabs` & `host_permissions` (`http://*/*`, `https://*/*`):** Used exclusively by the local background service worker to retrieve and cache the favicon (`favIconUrl`) of domains you explicitly pin to your start page, as well as to fetch search autocomplete suggestions from your chosen search engine (Google, Yandex, DuckDuckGo, or Bing) when typing in the search bar.

## 3. Third-Party Services
When you perform a text search or visual image search, your query or image is sent directly from your browser to the search engine you selected. No intermediary servers are used.

## 4. Contact
If you have any questions regarding this policy, please open an issue in the official GitHub repository.
