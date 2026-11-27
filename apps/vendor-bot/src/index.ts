import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { Bot, InlineKeyboard } from "grammy";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config();
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });
dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });

const token = process.env.VENDOR_BOT_TOKEN;
if (!token) {
  throw new Error("VENDOR_BOT_TOKEN is missing");
}

interface MenuItem {
  name: string;
  price: number;
}

interface Vendor {
  id: string;
  name: string;
  items: MenuItem[];
}

const VENDORS: Vendor[] = [
  {
    id: "ice_vendor",
    name: "Ice Vendor",
    items: [
      { name: "Ice Block", price: 200 },
      { name: "Cold Bottled Water", price: 200 },
      { name: "Chilled Soft Drinks", price: 500 },
    ],
  },
  {
    id: "grandpa_chips",
    name: "Grandpa Chips",
    items: [
      { name: "Egg", price: 200 },
      { name: "Plastic Pack", price: 200 },
      { name: "Sausage", price: 300 },
      { name: "Beef", price: 400 },
      { name: "Crispy Chips (Regular)", price: 1200 },
      { name: "Chips + Egg Combo", price: 1500 },
      { name: "Chips + Sausage Combo", price: 1700 },
      { name: "Chips + Beef Combo", price: 1800 },
      { name: "Chips + Fried Chicken", price: 2300 },
    ],
  },
  {
    id: "delish_yamarita",
    name: "Delish Yamarita",
    items: [
      { name: "Egg", price: 300 },
      { name: "Ponmo", price: 300 },
      { name: "Pepper Stew", price: 400 },
      { name: "Sausage", price: 400 },
      { name: "Delish Pack + 1 Kebab", price: 2200 },
      { name: "Delish Pack + 2 Kebabs", price: 2600 },
      { name: "Delish Pack + 3 Kebabs", price: 3000 },
      { name: "Delish Pack + 4 Kebabs", price: 3400 },
      { name: "Delish Pack + 5 Kebabs", price: 3800 },
      { name: "Kings Pack + 1 Kebab", price: 3000 },
      { name: "Kings Pack + 2 Kebabs", price: 3400 },
      { name: "Kings Pack + 3 Kebabs", price: 3800 },
    ],
  },
  {
    id: "bread_warmer",
    name: "Bread Warmer",
    items: [
      { name: "Bread Warmer + 1 Sausage", price: 1900 },
      { name: "Bread Warmer + 2 Sausages", price: 2300 },
      { name: "Bread Warmer + 3 Sausages", price: 2700 },
      { name: "Jumbo Bread Warmer + 2 Sausages", price: 2900 },
      { name: "Extra Sausage", price: 400 },
      { name: "Extra Cheese Melt", price: 500 },
    ],
  },
  {
    id: "burritos",
    name: "Burritos",
    items: [
      { name: "Sausage", price: 300 },
      { name: "Chicken Only (Regular)", price: 1500 },
      { name: "Classic Beef Burrito", price: 1800 },
      { name: "Chicken Only (Super)", price: 2200 },
      { name: "Super Loaded Chicken Burrito", price: 2500 },
    ],
  },
  {
    id: "cu_pizza",
    name: "CU Pizza",
    items: [
      { name: "Extra Cheese", price: 700 },
      { name: "Beef Pizza Burger (Regular)", price: 2000 },
      { name: "Chicken Pizza Burger (Regular)", price: 2200 },
      { name: "Egg Beef Pizza Burger", price: 2400 },
      { name: "Personal Pepperoni Pizza", price: 3200 },
      { name: "Medium BBQ Chicken Pizza", price: 4500 },
    ],
  },
  {
    id: "abacha_vendor",
    name: "Abacha Vendor",
    items: [
      { name: "Plastic Pack", price: 100 },
      { name: "Pepper Sauce (per spoon)", price: 200 },
      { name: "Plantain", price: 300 },
      { name: "Beef", price: 500 },
      { name: "Abacha Special Plate", price: 1500 },
      { name: "Abacha + Fried Fish", price: 2200 },
      { name: "Abacha Deluxe (Fish + Ponmo + Kpomo)", price: 2800 },
    ],
  },
  {
    id: "suya_spot",
    name: "Suya Spot",
    items: [
      { name: "Suya (₦500)", price: 500 },
      { name: "Suya (₦1,000)", price: 1000 },
      { name: "Suya (₦1,500)", price: 1500 },
      { name: "Special Beef Suya (Large)", price: 2000 },
      { name: "Chicken Suya Combo", price: 2500 },
      { name: "Masa + Suya Deluxe", price: 2800 },
    ],
  },
  {
    id: "emabuop_g_foods",
    name: "Emabuop.G Foods",
    items: [
      { name: "Plastic Pack", price: 100 },
      { name: "Ponmo (Small)", price: 200 },
      { name: "Beef", price: 400 },
      { name: "Sliced Fish", price: 600 },
      { name: "Jollof Rice (Standard Pack)", price: 1200 },
      { name: "Fried Rice (Standard Pack)", price: 1200 },
      { name: "Jollof + Fried Chicken", price: 2200 },
    ],
  },
  {
    id: "breakthrough_pizza",
    name: "Breakthrough Pizza",
    items: [
      { name: "Pizza Burger (Regular)", price: 1500 },
      { name: "Pepperoni Pizza (Regular)", price: 2400 },
      { name: "Pizza Burger + Extra Chicken & Sausage", price: 2800 },
      { name: "Pizza Burger + Extra Chicken, Sausage & Cheese", price: 3200 },
      { name: "Supreme BBQ Meat Lovers Pizza", price: 4800 },
    ],
  },
  {
    id: "dg_and_g_boli",
    name: "DG and G Boli",
    items: [
      { name: "Plastic Pack", price: 100 },
      { name: "Egg", price: 200 },
      { name: "Ponmo", price: 300 },
      { name: "Beef", price: 500 },
      { name: "Roasted Plantain (Boli) Single", price: 500 },
      { name: "Boli + Pepper Sauce + Groundnut", price: 900 },
      { name: "Boli + Grilled Fish Deluxe", price: 2200 },
    ],
  },
  {
    id: "cu_spicy",
    name: "CU Spicy",
    items: [
      { name: "Ponmo", price: 200 },
      { name: "Fish (Small)", price: 400 },
      { name: "Round Fish", price: 600 },
      { name: "Fish (Medium)", price: 800 },
      { name: "Spicy Spaghetti + Chicken", price: 2000 },
      { name: "Spicy Rice + Turkey", price: 2800 },
    ],
  },
  {
    id: "the_fruits_place",
    name: "The Fruits Place",
    items: [
      { name: "Orange (each)", price: 200 },
      { name: "Apple (Small)", price: 300 },
      { name: "Bananas (Small bunch)", price: 400 },
      { name: "Pawpaw (Cut)", price: 500 },
      { name: "Watermelon Bowl (Chilled)", price: 600 },
      { name: "Mixed Fruit Salad Bowl", price: 1200 },
    ],
  },
  {
    id: "choice_waffles",
    name: "Choice Waffles",
    items: [
      { name: "Plastic Pack", price: 200 },
      { name: "Fried Egg", price: 300 },
      { name: "Egg Sauce", price: 500 },
      { name: "Sausage (Cut & Peppered)", price: 600 },
      { name: "Golden Belgian Waffles + Syrup", price: 1800 },
      { name: "Waffles + Scrambled Eggs & Sausage", price: 2600 },
    ],
  },
  {
    id: "pizza_republic_633",
    name: "6:33 Pizza Republic",
    items: [
      { name: "Extra Cheese (Topping)", price: 500 },
      { name: "Extra Chicken (Topping)", price: 600 },
      { name: "Classic Beef Burger", price: 1800 },
      { name: "Chicken BBQ Pizza (Small)", price: 2800 },
      { name: "Pepperoni Passion (Medium)", price: 4200 },
    ],
  },
  {
    id: "slash_shawarma",
    name: "Slash Shawarma",
    items: [
      { name: "Shawarma + 1 Sausage", price: 2000 },
      { name: "Shawarma + 2 Sausages", price: 2400 },
      { name: "Shawarma + 2 Sausages & Extra Chicken", price: 2800 },
      { name: "Shawarma + 3 Sausages & Extra Chicken", price: 3200 },
    ],
  },
  {
    id: "mary_j_413",
    name: "Mary J 4:13",
    items: [
      { name: "Parfait (Small)", price: 1000 },
      { name: "Parfait (Medium)", price: 1600 },
      { name: "Oreo Milkshake (Small)", price: 1800 },
      { name: "Shortbread Milkshake (Small)", price: 1800 },
      { name: "Super Rich Parfait (Large)", price: 2500 },
    ],
  },
  {
    id: "evelyn_concept",
    name: "Evelyn Concept",
    items: [
      { name: "Plastic Pack", price: 200 },
      { name: "Plantain", price: 300 },
      { name: "Ponmo", price: 300 },
      { name: "Beef", price: 500 },
      { name: "Fried Yamarita + Egg & Pepper Stew", price: 1800 },
    ],
  },
  {
    id: "fish_and_chips",
    name: "Fish and Chips",
    items: [
      { name: "Catfish (No Chips)", price: 2100 },
      { name: "Tilapia (Regular, No Chips)", price: 2400 },
      { name: "Catfish & Chips", price: 2700 },
      { name: "Tilapia & Chips (Regular)", price: 3000 },
    ],
  },
];

const HALLS = [
  "Daniel Hall",
  "Dorcas Hall",
  "Esther Hall",
  "John Hall",
  "Joseph Hall",
  "Lydia Hall",
  "Mary Hall",
  "Paul Hall",
  "Peter Hall",
  "Deborah Hall",
];

const VENDOR_PAGE_SIZE = 5;
const ITEM_PAGE_SIZE = 7;

// Merge full catalogue from packages/ai/src/recommend/data/prime-menu.json so every
// vendor and item Dine recommends is available on @chowdecktestvendor_bot.
function loadMergedVendors(): Vendor[] {
  const byName = new Map<string, Vendor>();
  for (const v of VENDORS) {
    byName.set(v.name.toLowerCase(), {
      id: v.id,
      name: v.name,
      items: [...v.items],
    });
  }

  const candidatePaths = [
    path.resolve(__dirname, "../../../packages/ai/src/recommend/data/prime-menu.json"),
    path.resolve(process.cwd(), "packages/ai/src/recommend/data/prime-menu.json"),
    path.resolve(process.cwd(), "../../packages/ai/src/recommend/data/prime-menu.json"),
  ];

  for (const p of candidatePaths) {
    if (!fs.existsSync(p)) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(p, "utf-8"));
      const list = Array.isArray(raw) ? raw : raw?.vendors || [];
      for (const pv of list) {
        const vName = (pv?.name || "").trim();
        if (!vName) continue;
        const key = vName.toLowerCase();
        const existing = byName.get(key);
        const pvItems: MenuItem[] = Array.isArray(pv.items)
          ? pv.items
              .filter((i: any) => i?.name && typeof i?.price === "number")
              .map((i: any) => ({ name: String(i.name).trim(), price: i.price }))
          : [];

        if (existing) {
          const seen = new Set(existing.items.map((i) => i.name.toLowerCase()));
          for (const it of pvItems) {
            if (!seen.has(it.name.toLowerCase())) {
              existing.items.push(it);
              seen.add(it.name.toLowerCase());
            }
          }
        } else {
          byName.set(key, {
            id: (pv.id || vName.toLowerCase().replace(/[^a-z0-9]+/g, "_")).slice(0, 32),
            name: vName,
            items: pvItems,
          });
        }
      }
      console.log(`✅ Loaded merged catalogue (${byName.size} vendors) from ${p}`);
      break;
    } catch (e) {
      console.warn("[VendorBot] Failed to load prime-menu.json:", e);
    }
  }

  return Array.from(byName.values());
}

const ALL_VENDORS = loadMergedVendors();

interface OrderSession {
  step: "idle" | "awaiting_hall" | "awaiting_room" | "awaiting_confirm";
  vendor?: Vendor;
  item?: MenuItem;
  hall?: string;
  room?: string;
  orderId?: string;
}

const sessions = new Map<number, OrderSession>();

function getSession(userId: number): OrderSession {
  if (!sessions.has(userId)) {
    sessions.set(userId, { step: "idle" });
  }
  return sessions.get(userId)!;
}

const bot = new Bot(token);

bot.command("start", async (ctx) => {
  if (ctx.from) {
    sessions.set(ctx.from.id, { step: "idle" });
  }

  const kb = new InlineKeyboard().text("🍔 Order Food", "vendors:1");
  await ctx.reply(
    "👋 Welcome to *Chowdeck Test Vendor*!\n\nTap *Order Food* below to browse vendors and place an order.",
    { reply_markup: kb, parse_mode: "Markdown" }
  );
});

bot.callbackQuery(/^vendors:(\d+)$/, async (ctx) => {
  await ctx.answerCallbackQuery();
  const page = Number(ctx.match[1]);
  const totalPages = Math.ceil(ALL_VENDORS.length / VENDOR_PAGE_SIZE);
  const start = (page - 1) * VENDOR_PAGE_SIZE;
  const slice = ALL_VENDORS.slice(start, start + VENDOR_PAGE_SIZE);

  const kb = new InlineKeyboard();
  for (const v of slice) {
    kb.text(v.name, `vendor:${v.id}:1`).row();
  }
  if (page > 1) {
    kb.text("◀️ Prev", `vendors:${page - 1}`);
  }
  if (page < totalPages) {
    kb.text("Next ▶️", `vendors:${page + 1}`);
  }

  await ctx.reply(`🍽 *Select a Vendor* (Page ${page}/${totalPages}):`, {
    reply_markup: kb,
    parse_mode: "Markdown",
  });
});

bot.callbackQuery(/^vendor:([^:]+):(\d+)$/, async (ctx) => {
  await ctx.answerCallbackQuery();
  const vendorId = ctx.match[1];
  const page = Number(ctx.match[2]);
  const vendor = ALL_VENDORS.find((v) => v.id === vendorId);

  if (!vendor) {
    await ctx.reply("❌ Vendor not found.");
    return;
  }

  const totalPages = Math.ceil(vendor.items.length / ITEM_PAGE_SIZE);
  const start = (page - 1) * ITEM_PAGE_SIZE;
  const slice = vendor.items.slice(start, start + ITEM_PAGE_SIZE);

  const kb = new InlineKeyboard();
  slice.forEach((item, idx) => {
    const absoluteIdx = start + idx;
    kb.text(`${item.name} — ₦${item.price.toLocaleString()}`, `item:${vendor.id}:${absoluteIdx}`).row();
  });

  if (page > 1) {
    kb.text("◀️ Prev", `vendor:${vendor.id}:${page - 1}`);
  }
  if (page < totalPages) {
    kb.text("Next ▶️", `vendor:${vendor.id}:${page + 1}`);
  }

  await ctx.reply(`🏪 *${vendor.name}* — Select an item (Page ${page}/${totalPages}):`, {
    reply_markup: kb,
    parse_mode: "Markdown",
  });
});

bot.callbackQuery(/^item:([^:]+):(\d+)$/, async (ctx) => {
  await ctx.answerCallbackQuery();
  const vendorId = ctx.match[1];
  const itemIdx = Number(ctx.match[2]);
  const vendor = ALL_VENDORS.find((v) => v.id === vendorId);
  const item = vendor?.items[itemIdx];

  if (!vendor || !item || !ctx.from) {
    await ctx.reply("❌ Item not found.");
    return;
  }

  const session = getSession(ctx.from.id);
  session.vendor = vendor;
  session.item = item;
  session.step = "awaiting_hall";

  const kb = new InlineKeyboard();
  HALLS.forEach((hall, idx) => {
    kb.text(hall, `hall:${hall}`);
    if (idx % 2 === 1) kb.row();
  });

  await ctx.reply(
    `📦 Selected *${item.name}* (₦${item.price.toLocaleString()}) from *${vendor.name}*.\n\n🏠 *Select your delivery Hall:*`,
    { reply_markup: kb, parse_mode: "Markdown" }
  );
});

bot.callbackQuery(/^hall:(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery();
  if (!ctx.from) return;

  const session = getSession(ctx.from.id);
  session.hall = ctx.match[1];
  session.step = "awaiting_room";

  await ctx.reply(`📍 Hall: *${session.hall}*\n\n🚪 Please enter your *room number*:`, {
    parse_mode: "Markdown",
  });
});

bot.on("message:text", async (ctx) => {
  if (!ctx.from) return;
  const text = ctx.message.text.trim();
  if (text.startsWith("/")) return;

  const session = getSession(ctx.from.id);

  if (session.step === "awaiting_hall") {
    session.hall = text;
    session.step = "awaiting_room";
    await ctx.reply(`📍 Hall: *${session.hall}*\n\n🚪 Please enter your *room number*:`, {
      parse_mode: "Markdown",
    });
    return;
  }

  if (session.step === "awaiting_room" && session.vendor && session.item) {
    session.room = text;
    session.step = "awaiting_confirm";

    const kb = new InlineKeyboard().text("✅ Confirm Order", "confirm_order");
    await ctx.reply(
      `📝 *Order Summary*\n\n` +
        `🏪 Vendor: *${session.vendor.name}*\n` +
        `🍽 Item: *${session.item.name}*\n` +
        `💵 Total: *₦${session.item.price.toLocaleString()}*\n` +
        `📍 Delivery: *${session.hall}*, Room *${session.room}*\n\n` +
        `Tap *Confirm Order* to get payment details.`,
      { reply_markup: kb, parse_mode: "Markdown" }
    );
  }
});

bot.callbackQuery("confirm_order", async (ctx) => {
  await ctx.answerCallbackQuery();
  if (!ctx.from) return;

  const session = getSession(ctx.from.id);
  if (!session.vendor || !session.item) {
    await ctx.reply("❌ No active order found. Send /start to begin.");
    return;
  }

  const orderId = `CTV-${Date.now().toString().slice(-6)}`;
  session.orderId = orderId;
  session.step = "idle";

  const kb = new InlineKeyboard().text("✅ Payment Sent", `paid:${orderId}`);

  await ctx.reply(
    `🧾 *Order #${orderId} Confirmed!*\n\n` +
      `🏪 Vendor: *${session.vendor.name}*\n` +
      `🍽 Item: *${session.item.name}*\n` +
      `📍 Delivery: *${session.hall || "Hall"}*, Room *${session.room || "Room"}*\n\n` +
      `Send ₦${session.item.price.toLocaleString()} to:\n` +
      `Account number: 0000000000\n` +
      `Bank: UBA\n` +
      `Name: Chowdeck Test Vendor`,
    { reply_markup: kb, parse_mode: "Markdown" }
  );
});

bot.callbackQuery(/^paid:(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery();
  const orderId = ctx.match[1];
  await ctx.reply(`🎉 Payment received for Order *#${orderId}*! Your meal is being prepared.`, {
    parse_mode: "Markdown",
  });
});

bot.catch((err) => {
  console.error("[VendorBot] Error:", err);
});

console.log("🍔 Chowdeck Test Vendor Bot starting...");
bot.start({
  onStart: (botInfo) => {
    console.log(`✅ Vendor Bot running as @${botInfo.username}`);
  },
});

