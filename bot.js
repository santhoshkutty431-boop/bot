const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  Events,
  GatewayIntentBits,
  Partials,
} = require("discord.js");
const fs = require("fs");
const http = require("http");
const path = require("path");

const TOKEN = "MTQ5MjU5MjU2ODkxMzg4NzM5NA.GmY1Ee.SYYHIdumlTasDD0pH8-gOcJnw7GUujby1Gf6Iw";
const PREFIX = "!";
const USERS_FILE = path.join(__dirname, "users.json");
const MIN_SPEED = 1000;
const DM_DELAY_BETWEEN_USERS = 1500;
const PORT = Number(process.env.PORT) || 3000;

const state = {
  users: [],
  message: "Hello! This is an automated DM.",
  speed: 60000,
  running: false,
  interval: null,
  sending: false,
};

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
  ],
  partials: [Partials.Channel],
});

function log(...args) {
  console.log(new Date().toISOString(), "-", ...args);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function ensureUsersFile() {
  try {
    if (!fs.existsSync(USERS_FILE)) {
      fs.writeFileSync(USERS_FILE, "[]", "utf8");
      log("Created users.json");
    }
  } catch (error) {
    console.error("Failed to create users.json:", error);
  }
}

function loadUsers() {
  ensureUsersFile();

  try {
    const raw = fs.readFileSync(USERS_FILE, "utf8");
    const parsed = JSON.parse(raw);

    if (!Array.isArray(parsed)) {
      throw new Error("users.json must contain an array.");
    }

    state.users = [...new Set(parsed.map((id) => String(id).trim()).filter(Boolean))];
    log("Loaded users:", state.users.length);
  } catch (error) {
    console.error("Failed to load users.json, resetting file:", error);
    state.users = [];

    try {
      fs.writeFileSync(USERS_FILE, "[]", "utf8");
    } catch (writeError) {
      console.error("Failed to reset users.json:", writeError);
    }
  }
}

function saveUsers() {
  try {
    fs.writeFileSync(USERS_FILE, JSON.stringify(state.users, null, 2), "utf8");
    log("Saved users:", state.users.length);
  } catch (error) {
    console.error("Failed to save users.json:", error);
  }
}

function parseUserId(input) {
  if (!input) return null;

  const cleaned = input.trim();
  const mentionMatch = cleaned.match(/^<@!?(\d+)>$/);
  if (mentionMatch) return mentionMatch[1];

  if (/^\d+$/.test(cleaned)) return cleaned;
  return null;
}

function buildPanelContent() {
  return [
    "**DM Control Panel**",
    `Status: ${state.running ? "RUNNING" : "STOPPED"}`,
    `Users: ${state.users.length}`,
    `Speed: ${state.speed}ms`,
    `Message: ${state.message}`,
  ].join("\n");
}

function buildPanelButtons() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("auto_dm_start")
        .setLabel("START")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId("auto_dm_stop")
        .setLabel("STOP")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId("auto_dm_status")
        .setLabel("STATUS")
        .setStyle(ButtonStyle.Primary)
    ),
  ];
}

async function safeReply(message, content) {
  try {
    await message.reply(content);
  } catch (error) {
    console.error("Reply failed:", error);
  }
}

async function sendDmCycle() {
  if (!state.running) return;

  if (state.sending) {
    log("Skipped DM cycle because the previous cycle is still running.");
    return;
  }

  if (state.users.length === 0) {
    log("Skipped DM cycle because no users are saved.");
    return;
  }

  state.sending = true;
  log("Starting DM cycle for", state.users.length, "users.");

  try {
    for (const userId of state.users) {
      if (!state.running) break;

      try {
        const user = await client.users.fetch(userId, { force: true });
        await user.send(state.message);
        log("DM sent:", `${user.tag} (${userId})`);
      } catch (error) {
        console.error("DM failed:", userId, error.message || error);
      }

      await sleep(DM_DELAY_BETWEEN_USERS);
    }
  } catch (error) {
    console.error("Unexpected error in DM cycle:", error);
  } finally {
    state.sending = false;
  }
}

function startAutoDm() {
  if (state.running) {
    return "Auto DM is already running.";
  }

  state.running = true;
  state.interval = setInterval(() => {
    sendDmCycle().catch((error) => {
      console.error("Interval DM cycle error:", error);
    });
  }, state.speed);

  sendDmCycle().catch((error) => {
    console.error("Initial DM cycle error:", error);
  });

  log("Auto DM started at", `${state.speed}ms`);
  return "Auto DM started.";
}

function stopAutoDm() {
  if (!state.running) {
    return "Auto DM is not running.";
  }

  state.running = false;

  if (state.interval) {
    clearInterval(state.interval);
    state.interval = null;
  }

  log("Auto DM stopped.");
  return "Auto DM stopped.";
}

function restartIntervalIfNeeded() {
  if (!state.running) return;

  if (state.interval) {
    clearInterval(state.interval);
  }

  state.interval = setInterval(() => {
    sendDmCycle().catch((error) => {
      console.error("Restarted interval DM cycle error:", error);
    });
  }, state.speed);

  log("Interval restarted with speed", `${state.speed}ms`);
}

function startHealthServer() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        ok: true,
        botReady: client.isReady(),
        running: state.running,
        users: state.users.length,
      })
    );
  });

  server.listen(PORT, "0.0.0.0", () => {
    log(`Health server listening on port ${PORT}`);
  });

  server.on("error", (error) => {
    console.error("Health server error:", error);
  });
}

client.once(Events.ClientReady, () => {
  log(`Logged in as ${client.user.tag}`);
  log(`Prefix: ${PREFIX}`);
  log(`Loaded users: ${state.users.length}`);
});

client.on(Events.MessageCreate, async (message) => {
  try {
    if (message.author.bot) return;
    if (!message.content.startsWith(PREFIX)) return;

    const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
    const command = (args.shift() || "").toLowerCase();

    log(`Command used: ${command} by ${message.author.tag}`);

    if (command === "panel") {
      await message.channel.send({
        content: buildPanelContent(),
        components: buildPanelButtons(),
      });
      await safeReply(message, "Panel sent.");
      return;
    }

    if (command === "adduser") {
      const userId = parseUserId(args[0]);

      if (!userId) {
        await safeReply(message, `Usage: ${PREFIX}adduser <@mention|userId>`);
        return;
      }

      if (state.users.includes(userId)) {
        await safeReply(message, "That user is already added.");
        return;
      }

      state.users.push(userId);
      saveUsers();
      log("User added:", userId);
      await safeReply(message, `User added: ${userId}`);
      return;
    }

    if (command === "setmsg") {
      const newMessage = args.join(" ").trim();

      if (!newMessage) {
        await safeReply(message, `Usage: ${PREFIX}setmsg <message>`);
        return;
      }

      state.message = newMessage;
      log("DM message updated.");
      await safeReply(message, "DM message updated.");
      return;
    }

    if (command === "setspeed") {
      const speed = Number(args[0]);

      if (!Number.isInteger(speed) || speed < MIN_SPEED) {
        await safeReply(message, `Speed must be a number greater than or equal to ${MIN_SPEED}ms.`);
        return;
      }

      state.speed = speed;
      restartIntervalIfNeeded();
      log("Speed updated:", `${state.speed}ms`);
      await safeReply(message, `Speed updated to ${state.speed}ms.`);
      return;
    }
  } catch (error) {
    console.error("Message handler error:", error);
    await safeReply(message, "An error occurred while processing that command.");
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (!interaction.isButton()) return;

    log(`Button clicked: ${interaction.customId} by ${interaction.user.tag}`);

    if (interaction.customId === "auto_dm_start") {
      await interaction.reply({
        content: startAutoDm(),
        ephemeral: true,
      });
      return;
    }

    if (interaction.customId === "auto_dm_stop") {
      await interaction.reply({
        content: stopAutoDm(),
        ephemeral: true,
      });
      return;
    }

    if (interaction.customId === "auto_dm_status") {
      await interaction.reply({
        content: buildPanelContent(),
        ephemeral: true,
      });
    }
  } catch (error) {
    console.error("Interaction handler error:", error);

    try {
      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({
          content: "Button action failed.",
          ephemeral: true,
        });
      }
    } catch (replyError) {
      console.error("Failed to send interaction error reply:", replyError);
    }
  }
});

client.on(Events.Error, (error) => {
  console.error("Discord client error:", error);
});

client.on(Events.Warn, (info) => {
  console.warn("Discord warning:", info);
});

client.on("shardDisconnect", (event, shardId) => {
  console.warn(`Shard ${shardId} disconnected:`, event.code, event.reason || "No reason");
});

client.on("shardReconnecting", (shardId) => {
  console.warn(`Shard ${shardId} reconnecting...`);
});

client.on("shardResume", (shardId, replayedEvents) => {
  log(`Shard ${shardId} resumed with ${replayedEvents} replayed events.`);
});

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection:", reason);
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught exception:", error);
});

async function connectBot() {
  if (!TOKEN || TOKEN === "PASTE_YOUR_BOT_TOKEN_HERE") {
    console.error("Please paste your Discord bot token into the TOKEN variable in bot.js");
    process.exit(1);
  }

  log("Starting Discord login...");

  try {
    await client.login(TOKEN.trim());
    log("Login request sent successfully. Waiting for ready event...");
  } catch (error) {
    console.error("client.login failed:", error.message || error);
    console.error("Check that the token is valid and that the bot has internet access on the host.");
    process.exit(1);
  }
}

async function shutdown(signal) {
  try {
    log(`Received ${signal}, shutting down.`);
    stopAutoDm();
    await client.destroy();
  } catch (error) {
    console.error("Shutdown error:", error);
  } finally {
    process.exit(0);
  }
}

process.on("SIGINT", () => {
  shutdown("SIGINT").catch((error) => console.error("SIGINT shutdown error:", error));
});

process.on("SIGTERM", () => {
  shutdown("SIGTERM").catch((error) => console.error("SIGTERM shutdown error:", error));
});

loadUsers();
startHealthServer();
connectBot().catch((error) => {
  console.error("Fatal startup error:", error);
  process.exit(1);
});
