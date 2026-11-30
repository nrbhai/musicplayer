/* Online Radio: a small, hand-picked set of quality stations.
 *
 * Every station here was chosen for: a reputable broadcaster, a stable HTTPS stream at a good
 * bitrate, and CORS access, so SoundAris's EQ, spatial FX and visualizer can process the sound.
 * (Checked 2026-11-27, new stations 2026-11-28, by actually playing each one through the app's audio chain. Left out on purpose:
 * SomaFM, which refuses web-page players; AIR's CloudFront feeds (News 24x7, FM Gold, FM Rainbow and
 * the Delhi/Mumbai/Kolkata/Bengaluru stations), which only allow akashvani.gov.in; BBC Radio 4 / 5 Live, which are UK-only; TAVR Media's Ukrainian
 * networks (Kiss FM, Hit FM, Melodia, ROKS), which block CORS; Suspilne, unreachable from outside
 * Ukraine. Turkmenistan has no public HTTPS station that plays, so it has none here.)
 *
 * This module draws the sidebar section, makes station artwork, keeps favourite stations, loads
 * hls.js on demand for HLS streams, and fetches "now playing" for stations that publish it.
 * Playback itself goes through js/app.js (window.soundarisPlayer).
 */
(function (global) {
  "use strict";

  const GROUPS = [
    "India",
    "All India Radio",
    "News",
    "English Pop",
    "Africa",
    "South Asia",
    "Middle East",
    "Eastern Europe & Central Asia",
    "Classical & Jazz",
    "Chill & Focus",
    "Discover",
  ];

  // colors: two stops for the generated station artwork
  const STATIONS = [
    // ---- India ----
    {
      id: "radio-udaan",
      group: "India",
      name: "Radio Udaan",
      mono: "RU",
      tagline: "Hindi music & community shows",
      location: "Online · India",
      description: "An independent Indian internet radio station with Hindi film music and community programmes, streamed at 256 kbps.",
      codec: "MP3",
      bitrate: 256,
      url: "https://stream.radioudaan.com/listen/radio_udaan/radio.mp3",
      homepage: "https://www.radioudaan.com/",
      colors: ["#173a8c", "#3f8fd9"],
    },
    {
      id: "gaane-purane",
      group: "India",
      name: "Bollywood Gaane Purane",
      mono: "GP",
      tagline: "Golden-era Hindi film songs",
      location: "Online · India",
      description: "Classic Hindi film songs from Bollywood's golden era. The most-voted Indian station in the Radio Browser directory.",
      codec: "MP3",
      bitrate: 128,
      url: "https://stream.zeno.fm/6n6ewddtad0uv",
      homepage: "https://gaanepurane.my-free.website/",
      colors: ["#8c1b3a", "#e8a33a"],
    },
    {
      id: "retro-bollywood-90s",
      group: "India",
      name: "Retro Bollywood 90s",
      mono: "90",
      tagline: "Hindi film hits of the 1990s",
      location: "Online · India",
      description: "Bollywood's 1990s hits, all day.",
      codec: "MP3",
      bitrate: 128,
      url: "https://stream.zeno.fm/fdgs82xkzhhvv",
      homepage: "https://radioretrobollywood.com/",
      colors: ["#0f6b5f", "#2fbf71"],
    },
    {
      id: "bollywood-hits-2010s",
      group: "India",
      name: "Bollywood Hits 2010s",
      mono: "BH",
      tagline: "Modern Hindi film songs",
      location: "Uber Radio · India",
      description: "Non-stop Bollywood songs from the 2010s, from Uber Radio's Bollywood channel, streamed at 128 kbps.",
      codec: "MP3",
      bitrate: 128,
      url: "https://drive.uber.radio/uber/bollywood2010s/icecast.audio",
      homepage: "https://drive.uber.radio/",
      colors: ["#b3123e", "#ff7a45"],
    },
    {
      id: "radio-maestro",
      group: "India",
      name: "Radio Maestro",
      mono: "RM",
      tagline: "Retro Tamil film music",
      location: "Vanavil FM",
      description: "Retro Tamil cinema music from Vanavil FM, streamed at 192 kbps.",
      codec: "AAC+",
      bitrate: 192,
      url: "https://s7.yesstreaming.net:8092/stream",
      homepage: "https://vanavilfm.com/",
      colors: ["#0b3b5c", "#1aa3c9"],
    },
    {
      id: "svbc-radio",
      group: "India",
      name: "SVBC Radio",
      mono: "SV",
      tagline: "Devotional · Tirumala",
      location: "Tirumala Tirupati Devasthanams",
      description: "Devotional music and programmes from Sri Venkateswara Bhakti Channel, run by TTD in Tirumala.",
      codec: "MP3",
      bitrate: 128,
      url: "https://radio.mslivecdn.com:6278/stream",
      homepage: "https://www.svbcttd.com/",
      colors: ["#a34a06", "#f4b740"],
    },
    {
      id: "bhakti-sangeet",
      group: "India",
      name: "Bhakti Sangeet",
      mono: "BS",
      tagline: "Bhajans & devotional songs",
      location: "Classic Radio · India",
      description: "Classic Hindi bhajans, aartis and devotional songs, all day. The most-voted bhajan station in the Radio Browser directory.",
      codec: "MP3",
      bitrate: 128,
      url: "https://stream.zeno.fm/epylmeu4zf7vv",
      homepage: "https://www.radioindia.in/classic-radio-bhakti-sangeet",
      colors: ["#c2410c", "#fbbf24"],
    },

    // ---- All India Radio ----
    // From akashvani.gov.in/radio/live.php (2026-11-28). The radio.wavespb.com streams play; they carry
    // AAC audio (~64 kbps) plus a still-image video track (~225 kbps), which is how AIR sends them.
    // Left out: the CloudFront streams (News 24x7, FM Gold, FM Rainbow, Delhi, Mumbai, Kolkata,
    // Bengaluru), which only allow akashvani.gov.in to play them (CORS).
    {
      id: "air-raagam",
      group: "All India Radio",
      name: "AIR Raagam",
      mono: "Rg",
      tagline: "Indian classical · Hindustani & Carnatic",
      location: "All India Radio",
      description: "All India Radio's round-the-clock classical music channel, with Hindustani and Carnatic performances.",
      codec: "HE-AAC",
      bitrate: 64,
      hls: true,
      url: "https://airhlspush.pc.cdn.bitgravity.com/httppush/hlspbaudioragam/hlspbaudioragam_Auto.m3u8",
      homepage: "https://newsonair.gov.in/",
      colors: ["#7a1f1a", "#e08a2c"],
    },
    {
      id: "air-vividh-bharati",
      group: "All India Radio",
      name: "Vividh Bharati",
      mono: "VB",
      tagline: "Hindi film songs & programmes",
      location: "All India Radio · Mumbai",
      description: "AIR's national entertainment service: Hindi film songs, request shows and classic programmes.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/146ed6ec6dea5a24/146ed6ec6dea5a24.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#b3541e", "#f4a259"],
    },
    {
      id: "air-gujarati",
      group: "All India Radio",
      name: "Akashvani Gujarati",
      mono: "GU",
      tagline: "Gujarati programmes & music",
      location: "All India Radio · Gujarat",
      description: "AIR's Gujarati service, with Gujarati music, news and programmes.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/8a1bb2ca9d2a6741/8a1bb2ca9d2a6741.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#c2410c", "#fbbf24"],
    },
    {
      id: "air-punjabi",
      group: "All India Radio",
      name: "Akashvani Punjabi",
      mono: "PJ",
      tagline: "Punjabi programmes & music",
      location: "All India Radio · Punjab",
      description: "AIR's Punjabi service, with Punjabi music, news and programmes.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/5adc4acbbdd1f6cf/5adc4acbbdd1f6cf.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#1d4ed8", "#f59e0b"],
    },
    {
      id: "air-tamil-nadu",
      group: "All India Radio",
      name: "Akashvani Tamil Nadu",
      mono: "TN",
      tagline: "Tamil programmes & music",
      location: "All India Radio · Tamil Nadu",
      description: "AIR's Tamil service, with Tamil music, news and programmes.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/d533f2af4f49bd6f/d533f2af4f49bd6f.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#9a3412", "#f97316"],
    },
    {
      id: "air-kerala",
      group: "All India Radio",
      name: "Akashvani Kerala",
      mono: "KL",
      tagline: "Malayalam programmes & music",
      location: "All India Radio · Kerala",
      description: "AIR's Malayalam service, with Malayalam music, news and programmes.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/6ff13de7ea9b53d7/6ff13de7ea9b53d7.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#166534", "#84cc16"],
    },
    {
      id: "air-bhuj",
      group: "All India Radio",
      name: "Akashvani Bhuj",
      mono: "BJ",
      tagline: "Kutch · Gujarati & Kutchi",
      location: "All India Radio · Bhuj",
      description: "AIR's Bhuj station, serving Kutch with Gujarati and Kutchi programmes and music.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/39f1810f00b8172a/39f1810f00b8172a.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#b45309", "#facc15"],
    },
    {
      id: "air-rajkot",
      group: "All India Radio",
      name: "Akashvani Rajkot",
      mono: "RJ",
      tagline: "Saurashtra · Gujarati",
      location: "All India Radio · Rajkot",
      description: "AIR's Rajkot station for Saurashtra, with Gujarati programmes and music.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/a70ba921067c93ce/a70ba921067c93ce.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#9a3412", "#fb923c"],
    },
    {
      id: "air-vbs-rajkot",
      group: "All India Radio",
      name: "Vividh Bharati Rajkot",
      mono: "VR",
      tagline: "Film songs · Rajkot",
      location: "All India Radio · Rajkot",
      description: "Vividh Bharati's Rajkot service: film songs and entertainment.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/0387680fa6c6da33/0387680fa6c6da33.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#7c2d12", "#f59e0b"],
    },
    {
      id: "air-vbs-ahmedabad",
      group: "All India Radio",
      name: "Vividh Bharati Ahmedabad",
      mono: "VA",
      tagline: "Film songs · Ahmedabad",
      location: "All India Radio · Ahmedabad",
      description: "Vividh Bharati's Ahmedabad service: film songs and entertainment.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/983903b6acb669f3/983903b6acb669f3.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#92400e", "#fcd34d"],
    },
    {
      id: "air-vadodara",
      group: "All India Radio",
      name: "Akashvani Vadodara",
      mono: "VD",
      tagline: "Gujarati programmes",
      location: "All India Radio · Vadodara",
      description: "AIR's Vadodara station, with Gujarati programmes and music.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/e1c63b2c2b58921f/e1c63b2c2b58921f.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#a16207", "#fde047"],
    },
    {
      id: "air-surat",
      group: "All India Radio",
      name: "Akashvani Surat",
      mono: "SU",
      tagline: "Gujarati programmes",
      location: "All India Radio · Surat",
      description: "AIR's Surat station, with Gujarati programmes and music.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/fc6ce69c53a3d739/fc6ce69c53a3d739.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#c2410c", "#fdba74"],
    },
    {
      id: "air-fm-gold-chennai",
      group: "All India Radio",
      name: "FM Gold Chennai",
      mono: "FG",
      tagline: "Retro songs & news",
      location: "All India Radio · Chennai",
      description: "AIR's FM Gold from Chennai: retro film songs with news bulletins.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/84ad819b3f45dc08/84ad819b3f45dc08.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#854d0e", "#eab308"],
    },
    {
      id: "air-fm-rainbow-chennai",
      group: "All India Radio",
      name: "FM Rainbow Chennai",
      mono: "FR",
      tagline: "Tamil & film hits",
      location: "All India Radio · Chennai",
      description: "AIR's FM Rainbow from Chennai: Tamil and film hits.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/b20ff2fc0bb34b3d/b20ff2fc0bb34b3d.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#0e7490", "#f43f5e"],
    },
    {
      id: "air-vb-tamil-chennai",
      group: "All India Radio",
      name: "Vividh Bharati Tamil",
      mono: "VT",
      tagline: "Tamil film songs",
      location: "All India Radio · Chennai",
      description: "Vividh Bharati's Tamil service from Chennai.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/f893db91dedcb4ab/f893db91dedcb4ab.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#9a3412", "#fbbf24"],
    },
    {
      id: "air-fm-rainbow-hyderabad",
      group: "All India Radio",
      name: "FM Rainbow Hyderabad",
      mono: "FH",
      tagline: "Telugu & film hits",
      location: "All India Radio · Hyderabad",
      description: "AIR's FM Rainbow from Hyderabad: Telugu and film hits.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/3a02c5c035815bb9/3a02c5c035815bb9.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#0369a1", "#f97316"],
    },
    {
      id: "air-vb-telugu-hyderabad",
      group: "All India Radio",
      name: "Vividh Bharati Telugu",
      mono: "VL",
      tagline: "Telugu film songs",
      location: "All India Radio · Hyderabad",
      description: "Vividh Bharati's Telugu service from Hyderabad.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/89969ad91f106dde/89969ad91f106dde.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#b91c1c", "#fbbf24"],
    },
    {
      id: "air-kochi",
      group: "All India Radio",
      name: "Akashvani Kochi",
      mono: "KC",
      tagline: "Malayalam programmes",
      location: "All India Radio · Kochi",
      description: "AIR's Kochi station, with Malayalam programmes and music.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/70400e7510e87cdf/70400e7510e87cdf.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#15803d", "#facc15"],
    },
    {
      id: "air-guwahati",
      group: "All India Radio",
      name: "Akashvani Guwahati",
      mono: "GW",
      tagline: "Assamese programmes",
      location: "All India Radio · Guwahati",
      description: "AIR Guwahati's Mahabahu channel, with Assamese programmes and music.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/d1712a1355f27abb/d1712a1355f27abb.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#065f46", "#34d399"],
    },
    {
      id: "air-patna",
      group: "All India Radio",
      name: "Akashvani Patna",
      mono: "PT",
      tagline: "Hindi & Bhojpuri programmes",
      location: "All India Radio · Patna",
      description: "AIR's Patna station, with Hindi and regional programmes from Bihar.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/c398958b3874b441/c398958b3874b441.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#9f1239", "#fb7185"],
    },
    {
      id: "air-cuttack",
      group: "All India Radio",
      name: "Akashvani Cuttack",
      mono: "CK",
      tagline: "Odia programmes",
      location: "All India Radio · Cuttack",
      description: "AIR's Cuttack station, with Odia programmes and music.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/fbcc67ea837b6ea7/fbcc67ea837b6ea7.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#7c2d12", "#fdba74"],
    },
    {
      id: "air-bhopal",
      group: "All India Radio",
      name: "Akashvani Bhopal",
      mono: "BP",
      tagline: "Hindi programmes",
      location: "All India Radio · Bhopal",
      description: "AIR's Bhopal station, with Hindi programmes from Madhya Pradesh.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/db4d6ae2847afb5e/db4d6ae2847afb5e.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#1e3a8a", "#60a5fa"],
    },
    {
      id: "air-jaipur",
      group: "All India Radio",
      name: "Akashvani Jaipur",
      mono: "JP",
      tagline: "Rajasthani & Hindi programmes",
      location: "All India Radio · Jaipur",
      description: "AIR's Jaipur station, with Rajasthani and Hindi programmes and music.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/ad081b4086797344/ad081b4086797344.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#be123c", "#fda4af"],
    },
    {
      id: "air-chandigarh",
      group: "All India Radio",
      name: "Akashvani Chandigarh",
      mono: "CH",
      tagline: "Punjabi & Hindi programmes",
      location: "All India Radio · Chandigarh",
      description: "AIR's Chandigarh station, with Punjabi and Hindi programmes.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/db4a912ff7882d9d/db4a912ff7882d9d.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#1e40af", "#fbbf24"],
    },
    {
      id: "air-srinagar",
      group: "All India Radio",
      name: "Akashvani Srinagar",
      mono: "SR",
      tagline: "Kashmiri programmes",
      location: "All India Radio · Srinagar",
      description: "AIR's Srinagar station, with Kashmiri and Urdu programmes and music.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/01e2be674a0543a6/01e2be674a0543a6.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#0f766e", "#5eead4"],
    },
    {
      id: "air-panaji",
      group: "All India Radio",
      name: "Akashvani Panaji",
      mono: "GO",
      tagline: "Konkani programmes · Goa",
      location: "All India Radio · Panaji",
      description: "AIR Panaji's Mahadei channel, with Konkani programmes and music from Goa.",
      codec: "AAC",
      bitrate: 64,
      hls: true,
      url: "https://radio.wavespb.com/live/029a89eb18474dbd/029a89eb18474dbd.m3u8",
      homepage: "https://akashvani.gov.in/radio/live.php",
      colors: ["#0e7490", "#fde68a"],
    },

    // ---- News ----
    {
      id: "bbc-world-service",
      group: "News",
      name: "BBC World Service",
      mono: "BBC",
      tagline: "World news & programmes",
      location: "BBC · London",
      description: "The BBC's international radio service: world news, analysis and documentaries, around the clock.",
      codec: "MP3",
      bitrate: 56,
      url: "https://stream.live.vc.bbcmedia.co.uk/bbc_world_service",
      homepage: "https://www.bbc.co.uk/worldserviceradio",
      colors: ["#1a1a1a", "#b80000"],
    },
    {
      id: "bbc-world-service-news",
      group: "News",
      name: "BBC World Service News",
      mono: "BBC",
      tagline: "Online news feed",
      location: "BBC · London",
      description: "The BBC World Service's online news feed: bulletins and news programmes from around the world.",
      codec: "MP3",
      bitrate: 56,
      url: "https://stream.live.vc.bbcmedia.co.uk/bbc_world_service_news_internet",
      homepage: "https://www.bbc.co.uk/worldserviceradio",
      colors: ["#3a0000", "#e03a3a"],
    },
    {
      id: "bloomberg-radio",
      group: "News",
      name: "Bloomberg Radio",
      mono: "BB",
      tagline: "World business & markets news",
      location: "Bloomberg · New York",
      description: "Bloomberg's live global business radio: world markets, company news, economics and interviews with leaders in finance, around the clock.",
      codec: "AAC",
      bitrate: 48,
      url: "https://stream.revma.ihrhls.com/zc301",
      homepage: "https://www.bloombergradio.com/",
      colors: ["#0b0b0b", "#f26b1d"],
    },
    // India news. AIR News 24x7 is left out: its HLS playlists list segments that 404 (checked
    // 2026-11-28, also the stream on newsonair.gov.in). Aaj Tak has no radio stream, so this is the
    // sound of its TV channel, pointed at the 180p rendition (~300 kbps) so it costs radio-like data.
    {
      id: "aaj-tak",
      group: "News",
      name: "Aaj Tak",
      mono: "AT",
      tagline: "Hindi news · live TV audio",
      location: "India Today Group · Noida",
      description: "Aaj Tak, India's most-watched Hindi news channel. This is the sound of its live TV broadcast, using the lowest video quality to save data.",
      codec: "AAC",
      bitrate: 255,
      hls: true,
      hlsJs: true, // TV stream: Chrome's built-in HLS player can't parse it in an <audio> element
      url: "https://aajtaklive-amd.akamaized.net/hls/live/2014416/aajtak/aajtaklive/live_180p/chunks.m3u8",
      homepage: "https://www.aajtak.in/livetv",
      colors: ["#1a1a1a", "#d71920"],
    },
    {
      id: "replay-news-hindi",
      group: "News",
      name: "Replay News Hindi",
      mono: "RN",
      tagline: "Hindi headlines every 5 minutes",
      location: "Replay News",
      description: "Short Hindi news bulletins, updated every five minutes, from Replay News.",
      codec: "MP3",
      bitrate: 128,
      url: "https://replaynewshi.ice.infomaniak.ch/replaynewshi-128.mp3",
      homepage: "https://www.replaynews.net/",
      colors: ["#1b3a5c", "#ff9933"],
    },
    // Middle East news. BBC Arabic radio is left out: the service closed in 2023 and its stream is silent.
    {
      id: "al-jazeera-english",
      group: "News",
      name: "Al Jazeera English",
      mono: "AJE",
      tagline: "World & Middle East news",
      location: "Al Jazeera · Doha",
      description: "Al Jazeera English's live audio: world news with in-depth Middle East coverage, around the clock.",
      codec: "HE-AAC",
      bitrate: 105,
      hls: true,
      url: "https://live-hls-audio-web-aje.getaj.net/VOICE-AJE/index.m3u8",
      homepage: "https://www.aljazeera.com/audio/live",
      colors: ["#1a1a1a", "#e0a526"],
    },
    {
      id: "al-jazeera-arabic",
      group: "News",
      name: "Al Jazeera Arabic",
      mono: "AJA",
      tagline: "Arab world news · Arabic",
      location: "Al Jazeera · Doha",
      description: "Al Jazeera's Arabic channel live: news from the Arab world and beyond, in Arabic.",
      codec: "AAC",
      bitrate: 99,
      hls: true,
      url: "https://live-hls-audio-web-aja.getaj.net/VOICE-AJA/index.m3u8",
      homepage: "https://www.aljazeera.net/",
      colors: ["#3a2a00", "#f0b429"],
    },

    // ---- English Pop ----
    {
      id: "heart-80s",
      group: "English Pop",
      name: "Heart 80s",
      mono: "80s",
      tagline: "Pop hits of the 1980s",
      location: "Global · UK",
      description: "The biggest pop hits of the 1980s, from Global's Heart network in the UK.",
      codec: "MP3",
      bitrate: 128,
      url: "https://media-ssl.musicradio.com/Heart80sMP3",
      homepage: "https://www.heart.co.uk/80s/",
      colors: ["#a3122a", "#ff5a7a"],
    },
    {
      id: "heart-90s",
      group: "English Pop",
      name: "Heart 90s",
      mono: "90s",
      tagline: "Pop hits of the 1990s",
      location: "Global · UK",
      description: "The biggest pop hits of the 1990s, from Global's Heart network in the UK.",
      codec: "MP3",
      bitrate: 128,
      url: "https://media-ssl.musicradio.com/Heart90sMP3",
      homepage: "https://www.heart.co.uk/90s/",
      colors: ["#b3204d", "#ff8a65"],
    },
    {
      id: "heart-00s",
      group: "English Pop",
      name: "Heart 00s",
      mono: "00s",
      tagline: "Pop hits of the 2000s",
      location: "Global · UK",
      description: "The biggest pop hits of the 2000s, from Global's Heart network in the UK.",
      codec: "MP3",
      bitrate: 128,
      url: "https://media-ssl.musicradio.com/Heart00sMP3",
      homepage: "https://www.heart.co.uk/00s/",
      colors: ["#c2185b", "#ffb74d"],
    },
    {
      id: "capital-uk",
      group: "English Pop",
      name: "Capital",
      mono: "C",
      tagline: "Today's biggest hits",
      location: "Global · UK",
      description: "Capital's national service: today's biggest pop and dance hits, from the UK's hit music network.",
      codec: "MP3",
      bitrate: 128,
      url: "https://media-ssl.musicradio.com/CapitalUKMP3",
      homepage: "https://www.capitalfm.com/",
      colors: ["#0b2545", "#1e88e5"],
    },
    {
      id: "1fm-top40",
      group: "English Pop",
      name: "1.FM Top 40",
      mono: "1FM",
      tagline: "Current pop hits",
      location: "1.FM · Switzerland",
      description: "Today's pop hits from 1.FM, a long-running internet radio network, streamed at 256 kbps.",
      codec: "MP3",
      bitrate: 256,
      url: "https://strm112.1.fm/top40_mobile_mp3",
      homepage: "https://www.1.fm/",
      colors: ["#e65100", "#ffc107"],
    },
    {
      id: "hd-radio-hot-100",
      group: "English Pop",
      name: "HD Radio – Hot 100",
      mono: "100",
      tagline: "US chart hits · no ads",
      location: "HD Radio · USA",
      description: "Today's biggest US chart hits, non-stop and commercial-free, streamed at 128 kbps.",
      codec: "MP3",
      bitrate: 128,
      url: "https://hdradiohot100-rfritschka.radioca.st/stream",
      homepage: "https://www.hd-radio.net/",
      colors: ["#0d3b66", "#e63946"],
    },

    // ---- Africa ----
    // homepage left out where no official site could be confirmed; the player then hides the link.
    {
      id: "metro-fm-lagos",
      group: "Africa",
      name: "Metro FM Lagos",
      mono: "MF",
      tagline: "Nigerian hits & Afrobeats",
      location: "Lagos · Nigeria",
      description: "Lagos radio with Nigerian hits, Afrobeats and the city's talk shows.",
      codec: "MP3",
      bitrate: 64,
      url: "https://go.webgateready.com/metrofm/radio.mp3",
      colors: ["#006b3f", "#2fbf71"],
    },
    {
      id: "afrobeat-international",
      group: "Africa",
      name: "Afrobeat International",
      mono: "AB",
      tagline: "Non-stop Afrobeats",
      location: "Online · West Africa",
      description: "Afrobeats and African pop from Nigeria, Ghana and across the continent, non-stop.",
      codec: "MP3",
      bitrate: 128,
      url: "https://listen.radioking.com/radio/397789/stream/449770",
      homepage: "https://welove.radio/radio/afrobeat-inter/",
      colors: ["#e65100", "#ffb300"],
    },
    {
      id: "jacaranda-fm",
      group: "Africa",
      name: "Jacaranda FM",
      mono: "JF",
      tagline: "Pop & adult hits",
      location: "Johannesburg · South Africa",
      description: "One of South Africa's biggest commercial stations, playing pop and adult hits in English and Afrikaans.",
      codec: "MP3",
      bitrate: 128,
      url: "https://live.jacarandafm.com/jacarandahigh.mp3",
      homepage: "https://www.jacarandafm.com/",
      colors: ["#0b5394", "#e8578f"],
    },
    {
      id: "kaya-fm",
      group: "Africa",
      name: "Kaya FM",
      mono: "KY",
      tagline: "Afro-soul, jazz & adult contemporary",
      location: "Johannesburg · South Africa",
      description: "Johannesburg's Kaya 959: Afro-soul, jazz, R&B and adult contemporary, with talk shows.",
      codec: "AAC",
      bitrate: 96,
      url: "https://edge.iono.fm/xice/82_medium.aac",
      homepage: "https://www.kaya959.co.za/",
      colors: ["#1b1b1b", "#d4a017"],
    },
    {
      id: "kameme-fm",
      group: "Africa",
      name: "Kameme FM",
      mono: "KM",
      tagline: "Kenyan music & talk · Kikuyu",
      location: "Nairobi · Kenya",
      description: "Kenya's popular Kikuyu-language station, with local music, news and talk.",
      codec: "AAC",
      bitrate: 128,
      url: "https://kamemefm-atunwadigital.streamguys1.com/kamemefm",
      colors: ["#7a0e0e", "#2e7d32"],
    },
    {
      id: "radio-one-tanzania",
      group: "Africa",
      name: "Radio One Stereo",
      mono: "R1",
      tagline: "Bongo Flava & East African pop",
      location: "Dar es Salaam · Tanzania",
      description: "Tanzania's long-running Radio One, with Bongo Flava, East African pop and Swahili programmes, streamed at 192 kbps.",
      codec: "MP3",
      bitrate: 192,
      url: "https://radioonetanzania.radioca.st/stream",
      homepage: "https://www.radio1.co.tz/",
      colors: ["#0d47a1", "#26c6da"],
    },
    {
      id: "sheger-fm",
      group: "Africa",
      name: "Sheger FM",
      mono: "SF",
      tagline: "Ethiopian music · Addis Ababa",
      location: "Addis Ababa · Ethiopia",
      description: "Sheger FM 102.1, a well-loved Addis Ababa station with Ethiopian music and Amharic programmes.",
      codec: "MP3",
      bitrate: 128,
      url: "https://stream.zenolive.com/y91n1vtbaw5tv",
      homepage: "https://www.shegerfm.com/",
      colors: ["#078930", "#fcdd09"],
    },
    {
      id: "hit-radio-maroc",
      group: "Africa",
      name: "Hit Radio",
      mono: "HR",
      tagline: "Moroccan & Arabic hits",
      location: "Casablanca · Morocco",
      description: "Morocco's hit-music station: Moroccan pop, Arabic hits, rap and international chart songs.",
      codec: "MP3",
      bitrate: 128,
      url: "https://stream.zeno.fm/une3a02mb",
      homepage: "https://www.hitradio.ma/",
      colors: ["#c1272d", "#f05a28"],
    },
    {
      id: "skyrock-casablanca",
      group: "Africa",
      name: "Skyrock Casablanca",
      mono: "SK",
      tagline: "Rap & urban hits",
      location: "Casablanca · Morocco",
      description: "Skyrock's Moroccan station: rap, R&B and urban hits from Morocco and abroad.",
      codec: "AAC",
      bitrate: 128,
      url: "https://icecast.skyrock.net/s/casa_aac_64k",
      homepage: "https://skyrock.fm/",
      colors: ["#111111", "#e30613"],
    },
    {
      id: "amr-diab-radio",
      group: "Africa",
      name: "Amr Diab Radio",
      mono: "AD",
      tagline: "Arabic pop · Amr Diab",
      location: "Online · Egypt",
      description: "Songs by Egyptian pop star Amr Diab, all day.",
      codec: "MP3",
      bitrate: 128,
      url: "https://stream.zeno.fm/xa4yhh4k838uv",
      homepage: "https://zeno.fm/radio/amr-diab-radio/",
      colors: ["#5d4037", "#ffb74d"],
    },
    {
      id: "radio-mix-congolaise",
      group: "Africa",
      name: "Radio Mix Congolaise",
      mono: "MC",
      tagline: "Soukous & Congolese rumba",
      location: "Online · DR Congo",
      description: "Soukous, ndombolo and Congolese rumba, classic and new.",
      codec: "AAC",
      bitrate: 96,
      url: "https://stream.zeno.fm/qe5g83upga0uv",
      homepage: "https://zeno.fm/radio/radio-mix-congolaise/",
      colors: ["#007fff", "#f7d618"],
    },
    {
      id: "top-congo-fm",
      group: "Africa",
      name: "Top Congo FM",
      mono: "TC",
      tagline: "News & talk · French",
      location: "Kinshasa · DR Congo",
      description: "Kinshasa's leading news and talk station, in French.",
      codec: "MP3",
      bitrate: 96,
      url: "https://topcongofm2.ice.infomaniak.ch/topcongofm2-64.mp3",
      colors: ["#003f7f", "#ce1021"],
    },
    {
      id: "radio-mars",
      group: "Africa",
      name: "Radio Mars",
      mono: "MR",
      tagline: "Sports radio",
      location: "Casablanca · Morocco",
      description: "Morocco's sports station: live football, match talk and sports news, in Arabic and French.",
      codec: "MP3",
      bitrate: 128,
      url: "https://radiomars.ice.infomaniak.ch/radiomars-128.mp3",
      homepage: "https://radiomars.ma/",
      colors: ["#004d40", "#e53935"],
    },

    // ---- South Asia ----
    {
      id: "radio-kantipur",
      group: "South Asia",
      name: "Radio Kantipur",
      mono: "RK",
      tagline: "Nepali music, news & talk",
      location: "Kathmandu · Nepal",
      description: "Kantipur FM 96.1, Nepal's best-known private station, with Nepali music, news and talk.",
      codec: "MP3",
      bitrate: 128,
      url: "https://radio-broadcast.ekantipur.com/stream",
      homepage: "https://radiokantipur.com/",
      colors: ["#b71c1c", "#1565c0"],
    },
    {
      id: "kalika-fm",
      group: "South Asia",
      name: "Kalika FM",
      mono: "KF",
      tagline: "Nepali songs & programmes",
      location: "Chitwan · Nepal",
      description: "Kalika FM 95.2 from Chitwan, the most-voted Nepali station in the Radio Browser directory.",
      codec: "MP3",
      bitrate: 128,
      url: "https://streaming.softnep.net:10828/stream",
      homepage: "http://www.kalikafm.com.np/",
      colors: ["#c62828", "#ff8f00"],
    },
    {
      id: "hits-fm-nepal",
      group: "South Asia",
      name: "Hits FM",
      mono: "HF",
      tagline: "Nepali & English hits",
      location: "Kathmandu · Nepal",
      description: "Hits FM 91.2, Kathmandu's music station for Nepali and English hits.",
      codec: "MP3",
      bitrate: 64,
      url: "https://usa15.fastcast4u.com/proxy/hitsfm912?mp=/1",
      homepage: "http://www.hitsfm.com.np/",
      colors: ["#0d47a1", "#e53935"],
    },
    {
      id: "radio-goongoon",
      group: "South Asia",
      name: "Radio GoonGoon",
      mono: "GG",
      tagline: "Bangla songs",
      location: "Online · Bangladesh",
      description: "Bangla songs, old and new, streamed at 192 kbps.",
      codec: "MP3",
      bitrate: 192,
      url: "https://audio.streamcast.xyz/listen/radiogoongoon/radio.mp3",
      homepage: "https://radiogoongoon.com/",
      colors: ["#006a4e", "#43a047"],
    },
    {
      id: "radio-bhumi",
      group: "South Asia",
      name: "Radio Bhumi",
      mono: "RB",
      tagline: "Bangla music",
      location: "Online · Bangladesh",
      description: "Bangla music radio, streamed at 192 kbps.",
      codec: "MP3",
      bitrate: 192,
      url: "https://stream.zeno.fm/be5bqmk1k18uv",
      homepage: "https://www.radiobhumi.fm/",
      colors: ["#00695c", "#f42a41"],
    },
    {
      id: "peoples-radio-bd",
      group: "South Asia",
      name: "Peoples Radio",
      mono: "PR",
      tagline: "Music & talk",
      location: "Dhaka · Bangladesh",
      description: "Peoples Radio 91.6 FM, a Dhaka station with Bangla music and talk shows.",
      codec: "MP3",
      bitrate: 96,
      url: "https://s3.myradiostream.com:14498/listen.mp3",
      homepage: "https://peoplesradio.fm/",
      colors: ["#1b5e20", "#c0ca33"],
    },
    {
      id: "hum-fm",
      group: "South Asia",
      name: "Hum FM",
      mono: "HM",
      tagline: "Pakistani & Bollywood music",
      location: "Karachi · Pakistan",
      description: "Hum FM 106.2, a Karachi music station playing Pakistani pop and Bollywood songs.",
      codec: "MP3",
      bitrate: 96,
      url: "https://server.mediacast4u.stream/8002/stream",
      homepage: "https://www.1062.fm/",
      colors: ["#01411c", "#2e7d32"],
    },
    {
      id: "radio-pakistan-islamabad",
      group: "South Asia",
      name: "Radio Pakistan",
      mono: "PBC",
      tagline: "News & programmes · Urdu",
      location: "Islamabad · Pakistan",
      description: "Pakistan Broadcasting Corporation's Islamabad service: news, current affairs and programmes in Urdu.",
      codec: "MP3",
      bitrate: 128,
      url: "https://whmsonic.radio.gov.pk:7003/stream",
      homepage: "https://radio.gov.pk/",
      colors: ["#01411c", "#7cb342"],
    },
    {
      id: "fm-93-lahore",
      group: "South Asia",
      name: "FM 93 Lahore",
      mono: "93",
      tagline: "Radio Pakistan's FM channel",
      location: "Lahore · Pakistan",
      description: "Radio Pakistan's FM 93 channel from Lahore, with music and light programmes.",
      codec: "MP3",
      bitrate: 128,
      url: "https://whmsonic.radio.gov.pk:8088/stream",
      homepage: "https://radio.gov.pk/",
      colors: ["#004d40", "#26a69a"],
    },
    {
      id: "hiru-fm",
      group: "South Asia",
      name: "Hiru FM",
      mono: "HR",
      tagline: "Sinhala hits",
      location: "Colombo · Sri Lanka",
      description: "Hiru FM, one of Sri Lanka's most popular Sinhala music stations.",
      codec: "MP3",
      bitrate: 128,
      url: "https://radio.lotustechnologieslk.net:2020/stream/hirufmgarden",
      homepage: "https://www.hirufm.lk/",
      colors: ["#8d1b1b", "#ffb300"],
    },
    {
      id: "lakhanda",
      group: "South Asia",
      name: "Lakhanda",
      mono: "LK",
      tagline: "Sinhala music & programmes",
      location: "Colombo · Sri Lanka",
      description: "Lakhanda, the radio channel of Sri Lanka's ITN, with Sinhala music, news and programmes.",
      codec: "MP3",
      bitrate: 128,
      url: "https://cp12.serverse.com/proxy/itnfm?mp=/stream",
      homepage: "https://www.lakhandaradio.lk/",
      colors: ["#8a1538", "#f9a825"],
    },
    {
      id: "slbc-tamil",
      group: "South Asia",
      name: "SLBC Tamil Service",
      mono: "ST",
      tagline: "Tamil music & programmes",
      location: "Colombo · Sri Lanka",
      description: "The Sri Lanka Broadcasting Corporation's Tamil National Service.",
      codec: "MP3",
      bitrate: 128,
      url: "https://stream.zeno.fm/xekhrn4zetzuv",
      colors: ["#e65100", "#ffca28"],
    },

    // ---- Middle East ----
    {
      id: "radio-navahang",
      group: "Middle East",
      name: "Radio Navahang",
      mono: "NV",
      tagline: "Persian pop",
      location: "Online · Iran",
      description: "Persian pop music, the most-voted Iranian station in the Radio Browser directory.",
      codec: "MP3",
      bitrate: 128,
      url: "https://navairan.com/;stream.nsv",
      homepage: "https://www.navahang.com/",
      colors: ["#239f40", "#da0000"],
    },
    {
      id: "radio-simorgh",
      group: "Middle East",
      name: "Radio Simorgh",
      mono: "SM",
      tagline: "Traditional Iranian music",
      location: "Online · Iran",
      description: "Authentic Iranian traditional and classical music.",
      codec: "MP3",
      bitrate: 128,
      url: "https://stream.zeno.fm/9svfnobkrxrvv",
      colors: ["#0b6e4f", "#c9a227"],
    },
    {
      id: "city-1016",
      group: "Middle East",
      name: "City 1016",
      mono: "CT",
      tagline: "Arabic hits",
      location: "Dubai · UAE",
      description: "Dubai's City 1016, playing the latest Arabic hits.",
      codec: "MP3",
      bitrate: 128,
      url: "https://n07.radiojar.com/gmwyu8xdrxquv",
      homepage: "https://www.city1016.ae/",
      colors: ["#00732f", "#ef3340"],
    },
    {
      id: "dj-radio-dubai",
      group: "Middle East",
      name: "DJ Radio Dubai",
      mono: "DJ",
      tagline: "Dance & electronic",
      location: "Dubai · UAE",
      description: "Dance, house and electronic music from Dubai, streamed at 192 kbps.",
      codec: "MP3",
      bitrate: 192,
      url: "https://listen.radioking.com/radio/623812/stream/685903",
      homepage: "https://www.djradio.ae/",
      colors: ["#111111", "#00bcd4"],
    },
    {
      id: "mazaj-fm",
      group: "Middle East",
      name: "Mazaj FM",
      mono: "MZ",
      tagline: "Arabic hits",
      location: "Amman · Jordan",
      description: "Mazaj FM, Jordan's Arabic hit-music station, streamed at 192 kbps.",
      codec: "MP3",
      bitrate: 192,
      url: "https://mazajfm.ice.infomaniak.ch/mazajfm-192.mp3",
      homepage: "http://www.mazaj.fm/",
      colors: ["#007a3d", "#ce1126"],
    },
    {
      id: "galgalatz",
      group: "Middle East",
      name: "Galgalatz",
      mono: "GL",
      tagline: "Israeli & international hits",
      location: "Tel Aviv · Israel",
      description: "Galgalatz 91.8 FM, Israel's most popular music station, with Israeli and international hits.",
      codec: "MP3",
      bitrate: 128,
      url: "https://glzicylv01.bynetcdn.com/glglz_mp3",
      homepage: "https://glz.co.il/",
      colors: ["#0038b8", "#4fc3f7"],
    },
    {
      id: "kan-bet",
      group: "Middle East",
      name: "Kan Bet",
      mono: "KB",
      tagline: "News & talk · Hebrew",
      location: "Jerusalem · Israel",
      description: "Kan Bet, the news and current-affairs station of Israel's public broadcaster Kan.",
      codec: "MP3",
      bitrate: 128,
      url: "https://28563.live.streamtheworld.com/KAN_BET.mp3",
      homepage: "https://www.kan.org.il/",
      colors: ["#1a237e", "#90caf9"],
    },
    {
      id: "al-arabiya-fm",
      group: "Middle East",
      name: "Al Arabiya FM",
      mono: "AA",
      tagline: "Arabic hits & news",
      location: "Saudi Arabia",
      description: "Al Arabiya's radio station: Arabic and international hits with news bulletins.",
      codec: "AAC",
      bitrate: 128,
      hls: true,
      url: "https://fm.alarabiya.net/fm/myStream/playlist.m3u8",
      homepage: "https://www.alarabiya.net/ar/fm",
      colors: ["#bf360c", "#ff8a65"],
    },
    {
      id: "sba-riyadh-radio",
      group: "Middle East",
      name: "Riyadh Radio",
      mono: "RR",
      tagline: "Saudi radio · Arabic",
      location: "Riyadh · Saudi Arabia",
      description: "Riyadh Radio 91.5 FM from the Saudi Broadcasting Authority.",
      codec: "MP3",
      bitrate: 128,
      url: "https://stream.zeno.fm/pdeizhgrtrstv",
      homepage: "https://www.aloula.sa/en/live/riyadhradio",
      colors: ["#006c35", "#66bb6a"],
    },
    {
      id: "hala-fm",
      group: "Middle East",
      name: "Hala FM",
      mono: "HL",
      tagline: "Arabic music",
      location: "Muscat · Oman",
      description: "Hala FM, Muscat's Arabic music station.",
      codec: "MP3",
      bitrate: 64,
      url: "https://listen-halafm.sharp-stream.com/halafmlow.mp3",
      homepage: "https://halafm.com/",
      colors: ["#db161b", "#008000"],
    },
    {
      id: "oman-fm-904",
      group: "Middle East",
      name: "Oman FM 90.4",
      mono: "OM",
      tagline: "English radio · Oman",
      location: "Muscat · Oman",
      description: "Oman's national English-language radio station.",
      codec: "AAC",
      bitrate: 128,
      hls: true,
      url: "https://partwota.cdn.mgmlcdn.com/omengrdoorg/omengrdo.stream_aac/chunklist.m3u8",
      homepage: "https://ayn.om/",
      colors: ["#c8102e", "#2e7d32"],
    },

    // ---- Eastern Europe & Central Asia ----
    {
      id: "lux-fm",
      group: "Eastern Europe & Central Asia",
      name: "Lux FM",
      mono: "LX",
      tagline: "Ukrainian & international hits",
      location: "Kyiv · Ukraine",
      description: "Lux FM, a national Ukrainian music station with Ukrainian and international hits.",
      codec: "AAC",
      bitrate: 128,
      hls: true,
      url: "https://streamvideo.luxnet.ua/lux/smil:lux.stream.smil/playlist.m3u8",
      homepage: "https://lux.fm/",
      colors: ["#0057b7", "#ffd700"],
    },
    {
      id: "avtoradio-ukraine",
      group: "Eastern Europe & Central Asia",
      name: "Avtoradio",
      mono: "AV",
      tagline: "Pop & retro hits",
      location: "Kyiv · Ukraine",
      description: "Ukraine's Avtoradio: pop and retro hits, streamed at 320 kbps.",
      codec: "MP3",
      bitrate: 320,
      url: "https://cast.mediaonline.net.ua/avtoradio320",
      colors: ["#0d47a1", "#ffb300"],
    },
    {
      id: "lounge-fm",
      group: "Eastern Europe & Central Asia",
      name: "Lounge FM",
      mono: "LG",
      tagline: "Lounge & chill",
      location: "Kyiv · Ukraine",
      description: "Lounge FM from Kyiv: lounge, chill-out and easy listening, streamed at 320 kbps.",
      codec: "MP3",
      bitrate: 320,
      url: "https://cast.mediaonline.net.ua/loungefm320",
      colors: ["#263238", "#c0a062"],
    },
    {
      id: "russkoe-radio",
      group: "Eastern Europe & Central Asia",
      name: "Russkoye Radio",
      mono: "РР",
      tagline: "Russian pop",
      location: "Moscow · Russia",
      description: "Russkoye Radio, one of Russia's biggest stations, playing Russian-language pop only.",
      codec: "AAC",
      bitrate: 96,
      url: "https://rusradio.hostingradio.ru/rusradio96.aacp",
      homepage: "https://rusradio.ru/",
      colors: ["#c62828", "#1565c0"],
    },
    {
      id: "dfm-russian-dance",
      group: "Eastern Europe & Central Asia",
      name: "DFM Russian Dance",
      mono: "DFM",
      tagline: "Russian dance hits",
      location: "Moscow · Russia",
      description: "DFM's Russian Dance channel: Russian-language dance and pop hits.",
      codec: "AAC+",
      bitrate: 96,
      url: "https://dfm-dfmrusdance.hostingradio.ru/dfmrusdance96.aacp",
      homepage: "https://dfm.ru/",
      colors: ["#e91e63", "#ff9800"],
    },
    {
      id: "novoe-radio-fresh",
      group: "Eastern Europe & Central Asia",
      name: "Novoe Radio Fresh",
      mono: "NR",
      tagline: "New pop & dance",
      location: "Minsk · Belarus",
      description: "Novoe Radio's Fresh channel from Minsk: new pop and dance hits.",
      codec: "AAC",
      bitrate: 128,
      url: "https://live.novoeradio.by:444/live/novoeradio_fresh_aac128/icecast.audio",
      homepage: "https://www.novoeradio.by/",
      colors: ["#c8313e", "#4aa657"],
    },
    {
      id: "lider-fm",
      group: "Eastern Europe & Central Asia",
      name: "Lider FM",
      mono: "LF",
      tagline: "Pop hits",
      location: "Belarus",
      description: "Lider FM, a Belarusian pop-hits station, streamed at 160 kbps.",
      codec: "AAC",
      bitrate: 160,
      url: "https://icecast.lider-fm.by/liderfm",
      homepage: "https://liderfm.by/",
      colors: ["#b71c1c", "#43a047"],
    },
    {
      id: "shalqar",
      group: "Eastern Europe & Central Asia",
      name: "Shalqar",
      mono: "SH",
      tagline: "Kazakh radio",
      location: "Astana · Kazakhstan",
      description: "Shalqar, Kazakhstan's national Kazakh-language radio, with Kazakh music and programmes.",
      codec: "MP3",
      bitrate: 128,
      url: "https://radio-streams.kaztrk.kz/shalqar/shalqar/icecast.audio",
      homepage: "https://qazradio.fm/",
      colors: ["#00afca", "#fec50c"],
    },
    {
      id: "radio-nostalgie-kz",
      group: "Eastern Europe & Central Asia",
      name: "Radio Nostalgie",
      mono: "RN",
      tagline: "Retro pop",
      location: "Kazakhstan",
      description: "Retro pop hits from Kazakhstan, streamed at 320 kbps.",
      codec: "MP3",
      bitrate: 320,
      url: "https://listen7.myradio24.com/alexx333",
      colors: ["#006d77", "#83c5be"],
    },
    {
      id: "kyrgyzstan-obondoru",
      group: "Eastern Europe & Central Asia",
      name: "Kyrgyzstan Obondoru",
      mono: "KO",
      tagline: "Kyrgyz songs",
      location: "Bishkek · Kyrgyzstan",
      description: "Kyrgyzstan Obondoru, a Kyrgyz-songs station from the national broadcaster.",
      codec: "AAC",
      bitrate: 64,
      url: "https://cdn.radioplayer.kg:8443/obondoru64",
      homepage: "https://obondoru.kg/",
      colors: ["#e8112d", "#ffef00"],
    },
    {
      id: "tumar-fm",
      group: "Eastern Europe & Central Asia",
      name: "Tumar FM",
      mono: "TM",
      tagline: "Music & talk",
      location: "Bishkek · Kyrgyzstan",
      description: "Tumar FM from Bishkek, with Kyrgyz and Russian-language music.",
      codec: "MP3",
      bitrate: 128,
      url: "https://radio.tumar.fm:8005/stream",
      homepage: "https://www.tumar.fm/",
      colors: ["#d84315", "#ffca28"],
    },
    {
      id: "roshidon-fm",
      group: "Eastern Europe & Central Asia",
      name: "Roshidon FM",
      mono: "RF",
      tagline: "Uzbek classical music",
      location: "Uzbekistan",
      description: "Uzbek classical and traditional music.",
      codec: "MP3",
      bitrate: 128,
      url: "https://stream.zeno.fm/xo5sjlacpljuv",
      colors: ["#0099b5", "#1eb53a"],
    },
    {
      id: "yurd-fm",
      group: "Eastern Europe & Central Asia",
      name: "Yurd FM",
      mono: "YF",
      tagline: "Azerbaijani folk",
      location: "Baku · Azerbaijan",
      description: "Yurd FM from Baku: Azerbaijani folk and traditional music, streamed at 192 kbps.",
      codec: "MP3",
      bitrate: 192,
      url: "https://icecast.livetv.az/yurdfm",
      homepage: "http://www.yurdfm.az/",
      colors: ["#00b5e2", "#509e2f"],
    },
    {
      id: "ictimai-radio",
      group: "Eastern Europe & Central Asia",
      name: "İctimai Radio",
      mono: "İR",
      tagline: "Public radio · Azerbaijan",
      location: "Baku · Azerbaijan",
      description: "İctimai Radio 90 FM, Azerbaijan's public radio, streamed at 320 kbps.",
      codec: "AAC",
      bitrate: 320,
      hls: true,
      url: "https://stream.itv.az/rtmp:/radio/playlist.m3u8",
      homepage: "https://90fm.az/",
      colors: ["#ef3340", "#00b5e2"],
    },
    {
      id: "radio-chveneburi",
      group: "Eastern Europe & Central Asia",
      name: "Radio Chveneburi",
      mono: "CH",
      tagline: "Georgian folk & pop",
      location: "Tbilisi · Georgia",
      description: "Radio Chveneburi, playing Georgian folk and pop songs.",
      codec: "AAC",
      bitrate: 192,
      hls: true,
      url: "https://radio.cdn.xsg.ge/cld9-1050/chveneburi/index.m3u8",
      homepage: "https://radiochveneburi.ge/",
      colors: ["#b71c1c", "#ef9a9a"],
    },
    {
      id: "kiss-fm-armenia",
      group: "Eastern Europe & Central Asia",
      name: "Kiss FM Armenia",
      mono: "KA",
      tagline: "Pop & dance hits",
      location: "Yerevan · Armenia",
      description: "Kiss FM Armenia: pop and dance hits, streamed at 256 kbps.",
      codec: "MP3",
      bitrate: 256,
      url: "https://am.radioaurora.am/kiss",
      homepage: "https://www.kissfm.am/en/home",
      colors: ["#d90012", "#f2a800"],
    },
    {
      id: "jazz-fm-yerevan",
      group: "Eastern Europe & Central Asia",
      name: "Jazz FM Yerevan",
      mono: "JZ",
      tagline: "Jazz",
      location: "Yerevan · Armenia",
      description: "Jazz FM 106.9 from Yerevan, streamed at 256 kbps.",
      codec: "MP3",
      bitrate: 256,
      url: "https://de.auroramedia.am/jazz.mp3",
      homepage: "https://www.radiojazzfm.am/",
      colors: ["#0033a0", "#f2a800"],
    },

    // ---- Classical & Jazz ----
    {
      id: "fm-classique-plus",
      group: "Classical & Jazz",
      name: "France Musique Classique Plus",
      mono: "CP",
      tagline: "Classical",
      location: "Radio France · Paris",
      description: "Radio France's continuous classical music stream.",
      codec: "AAC",
      bitrate: 192,
      url: "https://icecast.radiofrance.fr/francemusiqueclassiqueplus-hifi.aac",
      homepage: "https://www.radiofrance.fr/francemusique",
      colors: ["#5b1a2b", "#b4475e"],
    },
    {
      id: "wqxr",
      group: "Classical & Jazz",
      name: "WQXR",
      mono: "QX",
      tagline: "Classical",
      location: "New York",
      description: "New York's classical music station, broadcasting since 1936.",
      codec: "MP3",
      bitrate: 128,
      url: "https://stream.wqxr.org/wqxr-web",
      homepage: "https://www.wqxr.org/",
      colors: ["#1f2a44", "#5a6f9e"],
    },
    {
      id: "fip-jazz",
      group: "Classical & Jazz",
      name: "FIP Jazz",
      mono: "FJ",
      tagline: "Jazz, classic to contemporary",
      location: "Radio France · Paris",
      description: "FIP's jazz channel, from the classics to today, curated by Radio France.",
      codec: "AAC",
      bitrate: 192,
      url: "https://icecast.radiofrance.fr/fipjazz-hifi.aac",
      homepage: "https://www.radiofrance.fr/fip/radio-jazz",
      colors: ["#3b2208", "#c27c2c"],
    },

    // ---- Chill & Focus ----
    {
      id: "ambient-sleeping-pill",
      group: "Chill & Focus",
      name: "Ambient Sleeping Pill",
      mono: "SP",
      tagline: "Ambient",
      location: "Independent",
      description: "Slow, spacious ambient music with no beats and no talk, for focus, reading and sleep. Streamed at 256 kbps.",
      codec: "MP3",
      bitrate: 256,
      url: "https://radio.stereoscenic.com/asp-h",
      homepage: "https://ambientsleepingpill.com/",
      colors: ["#0c2433", "#3a7ca5"],
    },
    {
      id: "rp-mellow",
      group: "Chill & Focus",
      name: "Radio Paradise Mellow",
      mono: "RP",
      tagline: "Mellow, eclectic",
      location: "Radio Paradise · California",
      description: "Radio Paradise's gentler mix: an eclectic, human-curated blend at 320 kbps. Listener-supported, no ads.",
      codec: "AAC",
      bitrate: 320,
      url: "https://stream.radioparadise.com/mellow-320",
      homepage: "https://radioparadise.com/",
      colors: ["#2d4a3e", "#7fb59a"],
    },

    // ---- Discover ----
    {
      id: "rp-main",
      group: "Discover",
      name: "Radio Paradise",
      mono: "RP",
      tagline: "Eclectic, human-curated",
      location: "Radio Paradise · California",
      description: "Listener-supported and ad-free: rock, world, electronica and more, hand-picked and seamlessly mixed.",
      codec: "AAC",
      bitrate: 320,
      url: "https://stream.radioparadise.com/aac-320",
      homepage: "https://radioparadise.com/",
      colors: ["#7a3b12", "#e3893b"],
    },
    {
      id: "fip",
      group: "Discover",
      name: "FIP",
      mono: "FIP",
      tagline: "Eclectic",
      location: "Radio France · Paris",
      description: "Paris's famously eclectic station: jazz, world, rock and classical in one flowing mix, with very little talk.",
      codec: "AAC",
      bitrate: 192,
      url: "https://icecast.radiofrance.fr/fip-hifi.aac",
      homepage: "https://www.radiofrance.fr/fip",
      colors: ["#b0174b", "#f0567f"],
    },
    {
      id: "kexp",
      group: "Discover",
      name: "KEXP",
      mono: "KX",
      tagline: "Indie & alternative",
      location: "Seattle",
      description: "Seattle's listener-powered station, known for discovering new music and for its live sessions.",
      codec: "AAC",
      bitrate: 160,
      url: "https://kexp.streamguys1.com/kexp160.aac",
      homepage: "https://www.kexp.org/",
      nowPlaying: { type: "kexp" },
      colors: ["#1d1d1f", "#d6a400"],
    },
    {
      id: "nts-1",
      group: "Discover",
      name: "NTS 1",
      mono: "NTS",
      tagline: "Underground & experimental",
      location: "London",
      description: "London's independent radio: shows by DJs and artists across every underground genre.",
      codec: "MP3",
      bitrate: 256,
      url: "https://streams.radiomast.io/nts1",
      homepage: "https://www.nts.live/",
      colors: ["#111111", "#5c5c5c"],
    },
  ];

  const byId = new Map(STATIONS.map((s) => [s.id, s]));
  const FAV_KEY = "soundarisRadioFavorites";

  // ---- Station artwork (generated, so nothing loads from third-party sites) ----
  function art(station) {
    if (station._art) return station._art;
    const [a, b] = station.colors;
    const mono = station.mono.length > 2 ? station.mono : station.mono;
    const size = mono.length > 2 ? 34 : 42;
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="' + a + '"/><stop offset="1" stop-color="' + b + '"/></linearGradient></defs>' +
      '<rect width="120" height="120" fill="url(#g)"/>' +
      '<g fill="none" stroke="#fff" stroke-opacity="0.16" stroke-width="3">' +
      '<circle cx="96" cy="96" r="22"/><circle cx="96" cy="96" r="38"/><circle cx="96" cy="96" r="54"/></g>' +
      '<text x="60" y="60" dy="0.35em" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="800" font-size="' +
      size + '" fill="#fff" letter-spacing="-1">' + mono.replace(/&/g, "&amp;").replace(/</g, "&lt;") + "</text></svg>";
    station._art = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    return station._art;
  }

  // ---- Favourites ----
  let favorites = new Set();
  try {
    favorites = new Set(JSON.parse(localStorage.getItem(FAV_KEY) || "[]"));
  } catch (e) {
    favorites = new Set();
  }
  function saveFavorites() {
    try {
      localStorage.setItem(FAV_KEY, JSON.stringify([...favorites]));
    } catch (e) {
      // Storage blocked: favourites last for this session only.
    }
  }
  function isFavorite(id) {
    return favorites.has(id);
  }
  function toggleFavorite(id) {
    if (!byId.has(id)) return false;
    if (favorites.has(id)) favorites.delete(id);
    else favorites.add(id);
    saveFavorites();
    render();
    return favorites.has(id);
  }

  // Listening order: favourites first, then the groups as listed.
  function orderedStations() {
    const favs = STATIONS.filter((s) => favorites.has(s.id));
    const rest = STATIONS.filter((s) => !favorites.has(s.id));
    return favs.concat(rest);
  }

  function adjacent(id, step) {
    const list = orderedStations();
    const i = list.findIndex((s) => s.id === id);
    if (i < 0) return list[0];
    return list[(i + step + list.length) % list.length];
  }

  // ---- hls.js, loaded only when an HLS station is played ----
  let hlsPromise = null;
  function loadHls() {
    if (global.Hls) return Promise.resolve(global.Hls);
    if (!hlsPromise) {
      hlsPromise = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "js/vendor/hls.light.min.js";
        s.async = true;
        s.onload = () => (global.Hls ? resolve(global.Hls) : reject(new Error("hls.js failed to load")));
        s.onerror = () => {
          hlsPromise = null;
          reject(new Error("hls.js failed to load"));
        };
        document.head.appendChild(s);
      });
    }
    return hlsPromise;
  }

  // ---- Now playing (only stations that publish it with CORS) ----
  let npTimer = null;
  let npStationId = null;

  async function fetchNowPlaying(station) {
    const cfg = station.nowPlaying;
    if (!cfg) return null;
    try {
      if (cfg.type === "kexp") {
        const res = await fetch("https://api.kexp.org/v2/plays/?limit=1&ordering=-airdate", { cache: "no-store" });
        const data = await res.json();
        const play = data && data.results && data.results[0];
        if (!play) return null;
        if (play.play_type !== "trackplay") return { artist: "", title: "On air: host break" };
        return { artist: play.artist || "", title: play.song || "" };
      }
    } catch (e) {
      return null;
    }
    return null;
  }

  function stopNowPlaying() {
    clearTimeout(npTimer);
    npTimer = null;
    npStationId = null;
  }

  function startNowPlaying(station) {
    if (npStationId === station.id) return;
    stopNowPlaying();
    if (!station.nowPlaying) return;
    npStationId = station.id;
    const tick = async () => {
      if (npStationId !== station.id) return;
      const info = await fetchNowPlaying(station);
      if (npStationId !== station.id) return;
      if (info && global.soundarisPlayer) global.soundarisPlayer.setRadioNowPlaying(station.id, info);
      npTimer = setTimeout(tick, 30000);
    };
    tick();
  }

  // ---- Sidebar section ----
  let current = { id: null, playing: false, buffering: false };

  function sync(trackId, playing, buffering) {
    const id = trackId && trackId.startsWith("radio:") ? trackId.slice(6) : null;
    const changed = id !== current.id || playing !== current.playing || Boolean(buffering) !== current.buffering;
    current = { id, playing: Boolean(playing), buffering: Boolean(buffering) };
    if (id && playing) startNowPlaying(byId.get(id));
    else stopNowPlaying();
    if (changed) render();
  }

  function stationRow(s) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "radio-item";
    btn.dataset.stationId = s.id;
    const isCurrent = current.id === s.id;
    if (isCurrent) btn.classList.add("active");
    if (isCurrent && current.playing) btn.classList.add("is-playing");
    if (isCurrent && current.buffering) btn.classList.add("is-buffering");
    btn.setAttribute("aria-pressed", String(isCurrent && current.playing));
    btn.title = s.name + " — " + s.tagline + " (" + s.codec + " " + s.bitrate + " kbps)";
    btn.innerHTML =
      '<img class="radio-art" alt="" width="34" height="34" src="' + art(s) + '" />' +
      '<span class="radio-text"><span class="radio-name"></span><span class="radio-sub"></span></span>' +
      '<span class="radio-state" aria-hidden="true">' +
      (favorites.has(s.id) ? '<svg class="radio-fav" viewBox="0 0 24 24"><path d="M12 21.2 10.6 20C5.4 15.3 2 12.2 2 8.4 2 5.3 4.4 3 7.4 3c1.7 0 3.4.8 4.6 2.1C13.2 3.8 14.9 3 16.6 3 19.6 3 22 5.3 22 8.4c0 3.8-3.4 6.9-8.6 11.6L12 21.2z"/></svg>' : "") +
      '<span class="radio-eq"><i></i><i></i><i></i></span>' +
      '<svg class="radio-play" viewBox="0 0 24 24"><polygon points="7 4 20 12 7 20 7 4"/></svg>' +
      "</span>";
    btn.querySelector(".radio-name").textContent = s.name;
    btn.querySelector(".radio-sub").textContent = s.tagline + " · " + s.bitrate + "k";
    btn.addEventListener("click", () => {
      if (!global.soundarisPlayer) return;
      if (current.id === s.id) global.soundarisPlayer.togglePlayPause();
      else global.soundarisPlayer.playStation(s.id);
    });
    li.appendChild(btn);
    return li;
  }

  // Search box above the list: matches name, tagline, city/language and group
  const fold = (t) =>
    String(t || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "");
  function matchesFilter(s, words) {
    if (!words.length) return true;
    const hay = fold([s.name, s.tagline, s.location, s.group, s.description].join(" "));
    return words.every((w) => hay.includes(w));
  }

  function render() {
    const list = document.getElementById("radioList");
    if (!list) return;
    const input = document.getElementById("radioSearch");
    const words = fold(input ? input.value : "").split(/\s+/).filter(Boolean);
    const scrollTop = list.scrollTop;
    list.innerHTML = "";
    const shown = STATIONS.filter((s) => matchesFilter(s, words));
    const favs = shown.filter((s) => favorites.has(s.id));
    const groups = (favs.length ? [["Favourites", favs]] : []).concat(
      GROUPS.map((g) => [g, shown.filter((s) => s.group === g && !favorites.has(s.id))])
    );
    let any = false;
    for (const [label, stations] of groups) {
      if (!stations.length) continue;
      any = true;
      const head = document.createElement("li");
      head.className = "radio-group-label";
      head.textContent = label;
      list.appendChild(head);
      stations.forEach((s) => list.appendChild(stationRow(s)));
    }
    if (!any) {
      const empty = document.createElement("li");
      empty.className = "radio-empty";
      empty.textContent = "No stations match “" + (input ? input.value.trim() : "") + "”.";
      list.appendChild(empty);
    }
    list.scrollTop = words.length ? 0 : scrollTop;

    // Channel count in the Live badge next to the "Online Radio" heading ("● 108 LIVE"),
    // from the stations actually listed.
    const count = document.getElementById("radioCount");
    if (count) {
      const total = STATIONS.filter((s) => GROUPS.includes(s.group)).length;
      count.textContent = total + " "; // the space keeps "108 Live" apart for screen readers; the badge's gap does it visually
      count.hidden = false;
      const badge = count.closest(".radio-live-badge");
      if (badge) badge.title = total + " live channels from hand-picked stations";
    }
  }

  global.soundarisRadio = {
    stations: STATIONS,
    get: (id) => byId.get(id) || null,
    art,
    adjacent,
    isFavorite,
    toggleFavorite,
    loadHls,
    sync,
    render,
  };

  document.addEventListener("DOMContentLoaded", () => {
    render();
    const input = document.getElementById("radioSearch");
    if (input) {
      input.addEventListener("input", render);
      input.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && input.value) {
          input.value = "";
          render();
        }
      });
    }
  });
})(window);
