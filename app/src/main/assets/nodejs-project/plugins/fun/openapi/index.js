// ─────────────────────────────────────────────────────────────────────────────
//  NANCY BOT — Open API Plugins (all 100% free, no API key required)
//  joke, quote, trivia, weather, urban, lyrics, anime, catfact, color
// ─────────────────────────────────────────────────────────────────────────────

const axios = require("axios");

// ── Joke (jokeapi.dev) ────────────────────────────────────────────────────
const jokePlugin = {
  name: "joke",
  aliases: ["jokes", "funny", "lol"],
  category: "fun",
  description: "Get a random joke. (jokeapi.dev, free, no key)",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const categoryMap = {
      dark: "Dark", programming: "Programming", misc: "Misc", pun: "Pun", spooky: "Spooky", christmas: "Christmas"
    };
    const cat = categoryMap[args[0]?.toLowerCase()] || "Any";

    try {
      await sock.sendMessage(from, { react: { text: "😂", key: raw.key } });
      const { data } = await axios.get(`https://v2.jokeapi.dev/joke/${cat}?blacklistFlags=nsfw,racist,sexist,explicit`, { timeout: 10000 });

      let joke = "";
      if (data.type === "twopart") {
        joke = `*Q:* ${data.setup}\n\n*A:* ${data.delivery}`;
      } else {
        joke = data.joke;
      }

      const categories = ["programming", "misc", "pun", "spooky", "dark"].join(", ");
      await sock.sendMessage(from, {
        text: `😂 *Joke [${data.category}]*\n\n${joke}\n\n_Categories: ${categories}_\n_Try: .joke dark / .joke programming_`
      }, { quoted: raw });
      await sock.sendMessage(from, { react: { text: "😂", key: raw.key } });
    } catch (err) {
      await sock.sendMessage(from, { text: "❌ Failed to fetch a joke.", edit: undefined });
    }
  }
};

// ── Quote (quotable.io) ───────────────────────────────────────────────────
const quotePlugin = {
  name: "quote",
  aliases: ["quotes", "inspire", "motivation"],
  category: "fun",
  description: "Get a random inspirational quote. (quotable.io, free)",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    try {
      await sock.sendMessage(from, { react: { text: "💭", key: raw.key } });
      const { data } = await axios.get("https://api.quotable.io/random?maxLength=250", { timeout: 10000 });

      await sock.sendMessage(from, {
        text: `💭 *Quote of the Moment*\n\n_"${data.content}"_\n\n— *${data.author}*\n\n_Tags: ${data.tags?.join(", ") || "N/A"}_`
      }, { quoted: raw });
      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
    } catch (err) {
      // Fallback to forismatic if quotable is down
      try {
        const { data } = await axios.get("https://api.forismatic.com/api/1.0/?method=getQuote&format=json&lang=en", { timeout: 10000 });
        await sock.sendMessage(from, {
          text: `💭 *Quote*\n\n_"${data.quoteText}"_\n\n— *${data.quoteAuthor || "Unknown"}*`
        }, { quoted: raw });
      } catch {
        await sock.sendMessage(from, { text: "❌ Failed to fetch a quote." }, { quoted: raw });
      }
    }
  }
};

// ── Trivia (Open Trivia DB) ───────────────────────────────────────────────
const triviaPlugin = {
  name: "trivia",
  aliases: ["quiz", "question"],
  category: "fun",
  description: "Get a random trivia question. (opentdb.com, free)",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const diffMap = { easy: "easy", medium: "medium", hard: "hard" };
    const diff = diffMap[args[0]?.toLowerCase()] || "medium";

    try {
      await sock.sendMessage(from, { react: { text: "🧠", key: raw.key } });
      const { data } = await axios.get(`https://opentdb.com/api.php?amount=1&difficulty=${diff}&type=multiple`, { timeout: 10000 });

      if (data.response_code !== 0) throw new Error("API error");

      const q = data.results[0];
      // Decode HTML entities
      const decodeHTML = (str) => str.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#039;/g, "'");

      const question = decodeHTML(q.question);
      const correct = decodeHTML(q.correct_answer);
      const incorrect = q.incorrect_answers.map(decodeHTML);
      const allAnswers = [...incorrect, correct].sort(() => Math.random() - 0.5);
      const letters = ["A", "B", "C", "D"];

      let text = `*🧠 TRIVIA — ${decodeHTML(q.category)} [${q.difficulty.toUpperCase()}]*\n\n`;
      text += `📋 *Q:* ${question}\n\n`;
      allAnswers.forEach((ans, i) => {
        text += `${letters[i]}. ${ans}\n`;
      });
      text += `\n||*Answer: ${correct}*||`;
      text += `\n\n_Difficulty levels: easy, medium, hard_`;

      await sock.sendMessage(from, { text }, { quoted: raw });
      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
    } catch (err) {
      await sock.sendMessage(from, { text: "❌ Failed to fetch trivia question." }, { quoted: raw });
    }
  }
};

// ── Weather (wttr.in — totally free, NO key needed!) ─────────────────────
const weatherPlugin = {
  name: "weather",
  aliases: ["w", "temp", "forecast"],
  category: "search",
  description: "Get current weather for any city. (wttr.in, free, no key)",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const city = args.join(" ");
    if (!city) {
      return sock.sendMessage(from, {
        text: "🌤️ *Weather*\n\n*Usage:* `.weather <city>`\n*Example:* `.weather Karachi`"
      }, { quoted: raw });
    }

    const loadingMsg = await sock.sendMessage(from, { text: "🌤️ *Fetching weather...*" }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "🌤️", key: raw.key } });
      const { data } = await axios.get(`https://wttr.in/${encodeURIComponent(city)}?format=j1`, { timeout: 15000 });

      const current = data.current_condition[0];
      const loc = data.nearest_area[0];
      const area = loc.areaName[0].value;
      const country = loc.country[0].value;

      const tempC = current.temp_C;
      const tempF = current.temp_F;
      const feelsC = current.FeelsLikeC;
      const desc = current.weatherDesc[0].value;
      const humidity = current.humidity;
      const wind = current.windspeedKmph;
      const windDir = current.winddir16Point;
      const visibility = current.visibility;
      const uvIndex = current.uvIndex;

      const weatherEmoji = {
        "Sunny": "☀️", "Clear": "🌙", "Partly cloudy": "⛅", "Cloudy": "☁️",
        "Overcast": "☁️", "Rain": "🌧️", "Drizzle": "🌦️", "Snow": "❄️",
        "Blizzard": "🌨️", "Fog": "🌫️", "Thunder": "⛈️", "Mist": "🌫️"
      };
      const emoji = Object.keys(weatherEmoji).find(k => desc.includes(k)) ? weatherEmoji[Object.keys(weatherEmoji).find(k => desc.includes(k))] : "🌡️";

      await sock.sendMessage(from, { text: "✅ *Weather fetched!*", edit: loadingMsg.key });

      let text = `*乂 WEATHER REPORT 乂*\n\n`;
      text += `${emoji} *${desc}*\n`;
      text += `📍 *Location:* ${area}, ${country}\n\n`;
      text += `🌡️ *Temperature:* ${tempC}°C / ${tempF}°F\n`;
      text += `🤔 *Feels Like:* ${feelsC}°C\n`;
      text += `💧 *Humidity:* ${humidity}%\n`;
      text += `💨 *Wind:* ${wind} km/h (${windDir})\n`;
      text += `👁️ *Visibility:* ${visibility} km\n`;
      text += `☀️ *UV Index:* ${uvIndex}\n\n`;

      // 3-day forecast
      const forecast = data.weather;
      text += `📅 *3-Day Forecast:*\n`;
      forecast.forEach(day => {
        text += `• ${day.date}: ${day.mintempC}°C - ${day.maxtempC}°C\n`;
      });

      text += `\n_Weather via wttr.in — ${config.BOT_NAME}_`;

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, { text }, { quoted: raw });

    } catch (err) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: "❌ Could not fetch weather. Check the city name.", edit: loadingMsg.key });
    }
  }
};

// ── Urban Dictionary ──────────────────────────────────────────────────────
const urbanPlugin = {
  name: "urban",
  aliases: ["ud", "define", "slang"],
  category: "search",
  description: "Look up slang definitions on Urban Dictionary. (free, no key)",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const term = args.join(" ");
    if (!term) {
      return sock.sendMessage(from, {
        text: "📖 *Urban Dictionary*\n\n*Usage:* `.urban <slang term>`\n*Example:* `.urban slay`"
      }, { quoted: raw });
    }

    const loadingMsg = await sock.sendMessage(from, { text: "📖 *Searching Urban Dictionary...*" }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "📖", key: raw.key } });
      const { data } = await axios.get(`https://api.urbandictionary.com/v0/define?term=${encodeURIComponent(term)}`, { timeout: 10000 });

      if (!data.list || data.list.length === 0) {
        return sock.sendMessage(from, { text: `❌ No definition found for *${term}*.`, edit: loadingMsg.key });
      }

      const def = data.list[0];
      const definition = def.definition.replace(/\[|\]/g, "").substring(0, 500);
      const example = def.example.replace(/\[|\]/g, "").substring(0, 300);

      await sock.sendMessage(from, { text: "✅ *Definition found!*", edit: loadingMsg.key });

      let text = `*📖 URBAN DICTIONARY*\n\n`;
      text += `📌 *Term:* ${def.word}\n\n`;
      text += `📝 *Definition:*\n${definition}${def.definition.length > 500 ? "..." : ""}\n\n`;
      if (example) text += `💬 *Example:*\n_${example}${def.example.length > 300 ? "..." : ""}_\n\n`;
      text += `👍 ${def.thumbs_up.toLocaleString()} | 👎 ${def.thumbs_down.toLocaleString()}\n`;
      text += `✍️ *By:* ${def.author}`;

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, { text }, { quoted: raw });

    } catch (err) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: "❌ Failed to search Urban Dictionary.", edit: loadingMsg.key });
    }
  }
};

// ── Song Lyrics (lyrics.ovh) ──────────────────────────────────────────────
const lyricsPlugin = {
  name: "lyrics",
  aliases: ["lyric", "songlyrics"],
  category: "search",
  description: "Find song lyrics. (lyrics.ovh, free, no key)",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const query = args.join(" ");
    if (!query || !query.includes(" - ")) {
      return sock.sendMessage(from, {
        text: "🎵 *Song Lyrics*\n\n*Usage:* `.lyrics <artist> - <song>`\n*Example:* `.lyrics Eminem - Lose Yourself`"
      }, { quoted: raw });
    }

    const [artist, ...songParts] = query.split(" - ");
    const title = songParts.join(" - ");
    const loadingMsg = await sock.sendMessage(from, { text: "🎵 *Searching lyrics...*" }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "🎵", key: raw.key } });
      const { data } = await axios.get(`https://api.lyrics.ovh/v1/${encodeURIComponent(artist.trim())}/${encodeURIComponent(title.trim())}`, { timeout: 15000 });

      if (!data.lyrics) throw new Error("No lyrics found");

      const lyrics = data.lyrics.trim();
      const chunks = [];
      for (let i = 0; i < lyrics.length; i += 3500) {
        chunks.push(lyrics.substring(i, i + 3500));
      }

      await sock.sendMessage(from, { text: "✅ *Lyrics Found!*", edit: loadingMsg.key });
      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });

      await sock.sendMessage(from, {
        text: `🎵 *${title.toUpperCase()}*\n👤 *Artist:* ${artist}`
      }, { quoted: raw });

      for (const chunk of chunks) {
        await sock.sendMessage(from, { text: chunk });
        await new Promise(r => setTimeout(r, 500));
      }

    } catch (err) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: "❌ Lyrics not found. Check artist and song name.", edit: loadingMsg.key });
    }
  }
};

// ── Anime Search (Jikan — MyAnimeList free API) ───────────────────────────
const animePlugin = {
  name: "anime",
  aliases: ["animesearch"],
  category: "search",
  description: "Search for anime or manga info. (Jikan/MAL, free, no key)",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const query = args.join(" ");
    if (!query) {
      return sock.sendMessage(from, {
        text: "🌸 *Anime Search*\n\n*Usage:* `.anime <title>`\n*Example:* `.anime Naruto`"
      }, { quoted: raw });
    }

    const loadingMsg = await sock.sendMessage(from, { text: "🌸 *Searching anime...*" }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "🌸", key: raw.key } });
      const { data } = await axios.get(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(query)}&limit=1&sfw=true`, { timeout: 15000 });

      if (!data.data || data.data.length === 0) {
        return sock.sendMessage(from, { text: `❌ No anime found for *${query}*.`, edit: loadingMsg.key });
      }

      const a = data.data[0];
      await sock.sendMessage(from, { text: "✅ *Anime found!*", edit: loadingMsg.key });

      let caption = `*乂 ANIME INFO 乂*\n\n`;
      caption += `🌸 *Title:* ${a.title}\n`;
      caption += `🇯🇵 *JP Title:* ${a.title_japanese || "N/A"}\n`;
      caption += `📺 *Type:* ${a.type || "N/A"}\n`;
      caption += `📅 *Aired:* ${a.aired?.string || "N/A"}\n`;
      caption += `🎬 *Episodes:* ${a.episodes || "?"}\n`;
      caption += `⭐ *Score:* ${a.score || "N/A"} / 10\n`;
      caption += `🏆 *Rank:* #${a.rank || "N/A"}\n`;
      caption += `📊 *Status:* ${a.status || "N/A"}\n`;
      caption += `🎭 *Genres:* ${a.genres?.map(g => g.name).join(", ") || "N/A"}\n\n`;
      if (a.synopsis) {
        caption += `📖 *Synopsis:*\n_${a.synopsis.substring(0, 400)}${a.synopsis.length > 400 ? "..." : ""}_\n\n`;
      }
      caption += `🔗 *MAL:* ${a.url}\n\n_Via ${config.BOT_NAME}_`;

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });

      if (a.images?.jpg?.image_url) {
        await sock.sendMessage(from, { image: { url: a.images.jpg.image_url }, caption }, { quoted: raw });
      } else {
        await sock.sendMessage(from, { text: caption }, { quoted: raw });
      }

    } catch (err) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: "❌ Failed to search anime.", edit: loadingMsg.key });
    }
  }
};

// ── Cat Facts ─────────────────────────────────────────────────────────────
const catPlugin = {
  name: "catfact",
  aliases: ["cat", "catfacts", "meow"],
  category: "fun",
  description: "Get a random cat fact. (catfact.ninja, free)",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    try {
      await sock.sendMessage(from, { react: { text: "🐱", key: raw.key } });
      const { data } = await axios.get("https://catfact.ninja/fact", { timeout: 10000 });
      await sock.sendMessage(from, {
        text: `🐱 *Random Cat Fact*\n\n_${data.fact}_\n\n_Powered by ${config.BOT_NAME}_`
      }, { quoted: raw });
    } catch {
      await sock.sendMessage(from, { text: "❌ Failed to fetch cat fact." }, { quoted: raw });
    }
  }
};

// ── Random Color ──────────────────────────────────────────────────────────
const colorPlugin = {
  name: "color",
  aliases: ["colour", "hexcolor", "colorinfo"],
  category: "utility",
  description: "Get info about a color by hex code. (thecolorapi.com, free)",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    let hex = args[0]?.replace("#", "") || Math.floor(Math.random() * 16777215).toString(16).padStart(6, "0");

    try {
      await sock.sendMessage(from, { react: { text: "🎨", key: raw.key } });
      const { data } = await axios.get(`https://www.thecolorapi.com/id?hex=${hex}&format=json`, { timeout: 10000 });

      let text = `*🎨 COLOR INFO*\n\n`;
      text += `🖌️ *Name:* ${data.name?.value || "N/A"}\n`;
      text += `#️⃣ *HEX:* #${hex.toUpperCase()}\n`;
      text += `🔴 *RGB:* ${data.rgb?.value || "N/A"}\n`;
      text += `💙 *HSL:* ${data.hsl?.value || "N/A"}\n`;
      text += `🌈 *HSV:* ${data.hsv?.value || "N/A"}\n`;
      text += `🖥️ *CMYK:* ${data.cmyk?.value || "N/A"}\n`;
      text += `\n_Color image: https://singlecolorimage.com/get/${hex.toUpperCase()}/200x200_`;

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, {
        image: { url: `https://singlecolorimage.com/get/${hex.toUpperCase()}/400x400` },
        caption: text
      }, { quoted: raw });

    } catch {
      await sock.sendMessage(from, { text: "❌ Failed to fetch color info. Use a valid hex like `FF5733`." }, { quoted: raw });
    }
  }
};

// ── Random Dog/Animal Facts ────────────────────────────────────────────────
const dogPlugin = {
  name: "dog",
  aliases: ["dogfact", "dogpic", "woof"],
  category: "fun",
  description: "Get a random dog image with a fun fact.",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    try {
      await sock.sendMessage(from, { react: { text: "🐶", key: raw.key } });
      const [dogRes, factRes] = await Promise.all([
        axios.get("https://dog.ceo/api/breeds/image/random", { timeout: 10000 }),
        axios.get("https://dogapi.dog/api/v2/facts?limit=1", { timeout: 10000 })
      ]);

      const imageUrl = dogRes.data.message;
      const fact = factRes.data?.data?.[0]?.attributes?.body || "Dogs are amazing!";

      await sock.sendMessage(from, {
        image: { url: imageUrl },
        caption: `🐶 *Random Dog*\n\n🦴 *Fact:* _${fact}_\n\n_via ${config.BOT_NAME}_`
      }, { quoted: raw });
      await sock.sendMessage(from, { react: { text: "🐶", key: raw.key } });
    } catch {
      await sock.sendMessage(from, { text: "❌ Failed to fetch dog image." }, { quoted: raw });
    }
  }
};

// ── Number Fun Facts (numbersapi.com) ─────────────────────────────────────
const numberPlugin = {
  name: "numberfact",
  aliases: ["numfact", "numtrivia", "factnum"],
  category: "fun",
  description: "Get a fun fact about any number. (numbersapi.com, free)",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;
    const num = args[0] || Math.floor(Math.random() * 9999);
    const type = ["trivia", "math", "date", "year"].includes(args[1]) ? args[1] : "trivia";

    try {
      await sock.sendMessage(from, { react: { text: "🔢", key: raw.key } });
      const { data } = await axios.get(`http://numbersapi.com/${num}/${type}`, { timeout: 10000 });
      await sock.sendMessage(from, {
        text: `🔢 *Number Fact [${type.toUpperCase()}]*\n\n_${data}_\n\n_Try: .numberfact 42 math / .numberfact 2024 year_`
      }, { quoted: raw });
    } catch {
      await sock.sendMessage(from, { text: "❌ Failed to fetch number fact." }, { quoted: raw });
    }
  }
};

// ── NASA APOD (Astronomy Picture of the Day) — free, no key! ──────────────
const apodPlugin = {
  name: "apod",
  aliases: ["nasa", "space", "astronomy"],
  category: "search",
  description: "NASA Astronomy Picture of the Day. (DEMO key works free!)",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    const loadingMsg = await sock.sendMessage(from, { text: "🚀 *Fetching NASA APOD...*" }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "🔭", key: raw.key } });
      // NASA provides a free DEMO_KEY that works for 30 requests/hour
      const { data } = await axios.get("https://api.nasa.gov/planetary/apod?api_key=DEMO_KEY", { timeout: 20000 });

      await sock.sendMessage(from, { text: "✅ *APOD Fetched!*", edit: loadingMsg.key });

      let caption = `*🌌 NASA — ASTRONOMY PICTURE OF THE DAY*\n\n`;
      caption += `📸 *Title:* ${data.title}\n`;
      caption += `📅 *Date:* ${data.date}\n\n`;
      if (data.explanation) {
        caption += `📖 *Description:*\n_${data.explanation.substring(0, 600)}${data.explanation.length > 600 ? "..." : ""}_\n\n`;
      }
      caption += `_© NASA — via ${config.BOT_NAME}_`;

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });

      if (data.media_type === "image") {
        await sock.sendMessage(from, { image: { url: data.url }, caption }, { quoted: raw });
      } else {
        // Video (YouTube embed)
        await sock.sendMessage(from, { text: `${caption}\n\n🎬 *Video:* ${data.url}` }, { quoted: raw });
      }

    } catch (err) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, { text: "❌ Failed to fetch NASA APOD. Try again later.", edit: loadingMsg.key });
    }
  }
};

// ── Currency Exchange (ExchangeRate-API, free no-key endpoint) ─────────────
const currencyPlugin = {
  name: "currency",
  aliases: ["convert", "exchange", "forex"],
  category: "utility",
  description: "Convert currencies. (exchangerate.host, free, no key)",
  async execute(sock, m, args, config) {
    const from = m.chatId || m.raw?.key?.remoteJid;
    const raw = m.raw || m;

    // Usage: .currency 100 USD PKR
    if (args.length < 3) {
      return sock.sendMessage(from, {
        text: "💱 *Currency Converter*\n\n*Usage:* `.currency <amount> <FROM> <TO>`\n*Example:* `.currency 100 USD PKR`\n\n_Common codes: USD, PKR, EUR, GBP, INR, SAR, AED, CAD, AUD_"
      }, { quoted: raw });
    }

    const amount = parseFloat(args[0]);
    const from_curr = args[1].toUpperCase();
    const to_curr = args[2].toUpperCase();

    if (isNaN(amount)) {
      return sock.sendMessage(from, { text: "❌ Invalid amount. Use a number." }, { quoted: raw });
    }

    const loadingMsg = await sock.sendMessage(from, { text: "💱 *Converting...*" }, { quoted: raw });

    try {
      await sock.sendMessage(from, { react: { text: "💱", key: raw.key } });

      // Using open.er-api.com — completely free, no key
      const { data } = await axios.get(`https://open.er-api.com/v6/latest/${from_curr}`, { timeout: 10000 });

      if (data.result !== "success") throw new Error("API error");

      const rate = data.rates[to_curr];
      if (!rate) throw new Error(`Unknown currency: ${to_curr}`);

      const converted = (amount * rate).toFixed(4);
      const updateTime = new Date(data.time_last_update_utc).toDateString();

      await sock.sendMessage(from, { text: "✅ *Converted!*", edit: loadingMsg.key });

      let text = `*💱 CURRENCY CONVERTER*\n\n`;
      text += `📊 *${amount} ${from_curr}* = *${converted} ${to_curr}*\n\n`;
      text += `📈 *Rate:* 1 ${from_curr} = ${rate.toFixed(6)} ${to_curr}\n`;
      text += `🔄 *Reverse:* 1 ${to_curr} = ${(1 / rate).toFixed(6)} ${from_curr}\n`;
      text += `🕐 *Updated:* ${updateTime}\n\n`;
      text += `_via ${config.BOT_NAME}_`;

      await sock.sendMessage(from, { react: { text: "✅", key: raw.key } });
      await sock.sendMessage(from, { text }, { quoted: raw });

    } catch (err) {
      await sock.sendMessage(from, { react: { text: "❌", key: raw.key } });
      await sock.sendMessage(from, {
        text: `❌ Conversion failed. Check currency codes.\n_${err.message}_`,
        edit: loadingMsg.key
      });
    }
  }
};

module.exports = [
  jokePlugin, quotePlugin, triviaPlugin, weatherPlugin, urbanPlugin,
  lyricsPlugin, animePlugin, catPlugin, colorPlugin, dogPlugin,
  numberPlugin, apodPlugin, currencyPlugin
];
