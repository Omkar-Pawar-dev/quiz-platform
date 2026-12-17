# Privacy Notice

- **No accounts:** Neither hosts nor players create accounts or log in.
- **Ephemeral signaling:** Room codes, player IDs, nicknames (1–20 characters), and WebRTC connection setup messages (SDP/ICE) exist only in memory on the signaling server while a room is active (plus up to a 5-minute grace window after host disconnect).
- **Host-local quiz data:** Question sheets, uploaded images, scoring profiles, mode settings, answers, scores, and detailed reports stay in the host browser's IndexedDB and are never sent to or stored on the signaling server or GitHub Pages.
- **Peer-to-peer & TURN relay:** During gameplay, answers and results travel directly between the host browser and player browsers over WebRTC DataChannels. When a direct connection cannot be established (for example, on cellular networks), encrypted WebRTC traffic is relayed through Metered TURN servers, which necessarily observe peer IP addresses and relay bandwidth.
