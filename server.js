require("dotenv").config();
const express = require("express");
const bodyParser = require("body-parser");
const Redis = require("ioredis");
const { MessagingResponse } = require("twilio").twiml;

const app = express();
app.use(bodyParser.urlencoded({ extended: false }));

// Redis
// Redis (Upstash requires TLS)
const redis = new Redis(process.env.REDIS_URL, {
  tls: {
    rejectUnauthorized: false
  }
});

redis.ping()
  .then(() => console.log("✅ Redis connected"))
  .catch(err => console.error("❌ Redis connection failed", err));


// ===============================
// RESTAURANTS + MENU + IMAGES + DESC
// ===============================
const RESTAURANTS = {
  "1": {
    name: "Pizza Palace",
    menu: {
      "1": { name: "Pepperoni Pizza", price: 5000, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1764691473/res5_nvm9ay.jpgge/upload/v1764691423/res1_l68vtq.jpg", description: "Classic pepperoni pizza with mozzarella cheese" },
      "2": { name: "Chicken Supreme", price: 5500, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1764736467/salad_hxm1ub.jpg", description: "Chicken Supreme with fresh vegetables" },
      "3": { name: "Veggie Delight", price: 4800, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1764691431/res2_lkf6ap.jpg", description: "A healthy veggie pizza loaded with toppings" },
      "4": { name: "Cheese Burst", price: 5200, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1764691460/res4_pmwnjm.jpg", description: "Cheese lovers' dream with extra cheese" }
    }
  },
  "2": {
    name: "Mama Put Delight",
    menu: {
      "1": { name: "Jollof Rice + Chicken", price: 2500, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1764691484/res6_fftvzr.jpg", description: "Spicy jollof rice with tender chicken" },
      "2": { name: "Fried Rice + Turkey", price: 3000, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1761298771/frRic_utbve9.jpg", description: "Golden fried rice with juicy turkey" },
      "3": { name: "Plantain & Beans", price: 2000, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1761298720/beans_novref.jpg", description: "Sweet plantain served with beans stew" },
      "4": { name: "Egusi Soup + Pounded Yam", price: 3500, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1761298749/foegusi_pongq7.jpg", description: "Traditional egusi soup with pounded yam" }
    }
  },
  "3": {
    name: "Burger Hub",
    menu: {
      "1": { name: "Classic Burger", price: 3000, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1764691423/res1_l68vtq.jpg", description: "Juicy beef patty with lettuce and tomato" },
      "2": { name: "Cheese Burger", price: 3500, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1764691423/res1_l68vtq.jpg", description: "Beef patty with melted cheese and pickles" },
      "3": { name: "Chicken Burger", price: 3200, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1761298737/chicken_ufkhmc.jpg", description: "Grilled chicken with special sauce" },
      "4": { name: "Veggie Burger", price: 2800, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1764736440/friedChicken_c9zroz.jpg", description: "Delicious veggie patty with fresh veggies" }
    }
  },
  "4": {
    name: "Sushi World",
    menu: {
      "1": { name: "Salmon Nigiri", price: 4000, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1764691414/fufuVe_iayepv.jpg", description: "Fresh salmon over sushi rice" },
      "2": { name: "Tuna Roll", price: 3800, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1764691431/res2_lkf6ap.jpg", description: "Tuna roll with avocado and cucumber" },
      "3": { name: "Veggie Roll", price: 3000, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1764691381/deliRice_yb4p8o.jpg", description: "Cucumber, avocado and carrot roll" },
      "4": { name: "Tempura Roll", price: 4500, image: "https://res.cloudinary.com/dnxxxn5iu/image/upload/v1764691423/res1_l68vtq.jpg", description: "Shrimp tempura with spicy mayo" }
    }
  }
};

// ===============================
// REDIS HELPERS
// ===============================
async function setState(user, state, data = {}) {
  await redis.set(user, JSON.stringify({ state, ...data }));
}
async function getState(user) {
  const data = await redis.get(user);
  return data ? JSON.parse(data) : null;
}
async function clearState(user) {
  await redis.del(user);
}

// ===============================
// HELPER: GENERATE ORDER SUMMARY
// ===============================
function generateOrderSummary(session) {
  const items = session.order_items.map(i => {
    const menuItem = RESTAURANTS[session.restId].menu[i.menuId];
    return `${menuItem.name} x${i.quantity} — ₦${menuItem.price * i.quantity}`;
  }).join("\n");

  const total = session.order_items.reduce((sum, i) => {
    const menuItem = RESTAURANTS[session.restId].menu[i.menuId];
    return sum + menuItem.price * i.quantity;
  }, 0);

  return { items, total };
}

// ===============================
// WHATSAPP ENTRY POINT
// ===============================
app.post("/whatsapp", async (req, res) => {
  const twiml = new MessagingResponse();
  const from = req.body.From;
  const body = (req.body.Body || "").trim();

  let session = await getState(from);

  // -------------------------------
  // FIRST MESSAGE: greet
  // -------------------------------
  if (!session) {
    if (["hi", "hello", "hey"].includes(body.toLowerCase())) {
      await setState(from, "greeted");

      const msg = twiml.message("👋 We are taking orders today!");
      msg.addInteractiveResponse({
        type: "button",
        body: { text: "Choose a restaurant below 👇" },
        action: {
          buttons: [
            { type: "reply", reply: { id: "rest_1", title: "Pizza Palace" } },
            { type: "reply", reply: { id: "rest_2", title: "Mama Put Delight" } },
            { type: "reply", reply: { id: "rest_3", title: "Burger Hub" } },
            { type: "reply", reply: { id: "rest_4", title: "Sushi World" } }
          ]
        }
      });

      return res.type("text/xml").send(twiml.toString());
    }

    twiml.message("Please say *Hi* to begin 😊");
    return res.type("text/xml").send(twiml.toString());
  }

  // -------------------------------
  // RESTAURANT SELECTED
  // -------------------------------
  if (body.startsWith("rest_")) {
    const restId = body.split("_")[1];
    const restaurant = RESTAURANTS[restId];

    if (!restaurant) {
      twiml.message("Invalid restaurant selected.");
      return res.type("text/xml").send(twiml.toString());
    }

    // Save state
    await setState(from, "ordering", { restId, order_items: [] });

    // Send menu images + descriptions
    const menu = restaurant.menu;
    for (const key in menu) {
      const item = menu[key];
      const m = twiml.message();
      m.body(`${item.name} — ₦${item.price}\n${item.description}`);
      m.media(item.image);
    }

    // Send buttons to select menu items
    const msg = twiml.message(`🍽️ Choose a menu item from *${restaurant.name}*`);
    msg.addInteractiveResponse({
      type: "button",
      body: { text: "Select a menu item 👇" },
      action: {
        buttons: Object.entries(menu).map(([id, item]) => ({
          type: "reply",
          reply: { id: `menu_${id}`, title: item.name }
        }))
      }
    });

    return res.type("text/xml").send(twiml.toString());
  }

  // -------------------------------
  // MENU ITEM SELECTED
  // -------------------------------
  if (body.startsWith("menu_")) {
    const menuId = body.split("_")[1];
    if (!session.restId) {
      twiml.message("Please select a restaurant first.");
      return res.type("text/xml").send(twiml.toString());
    }

    const item = RESTAURANTS[session.restId].menu[menuId];
    if (!item) {
      twiml.message("Invalid menu item.");
      return res.type("text/xml").send(twiml.toString());
    }

    // Add item to order with quantity 1 if not exists
    let order_items = session.order_items || [];
    const existing = order_items.find(i => i.menuId === menuId);
    if (!existing) order_items.push({ menuId, quantity: 1 });

    await setState(from, "adjusting_quantity", {
      restId: session.restId,
      menuId,
      order_items
    });

    const msg = twiml.message(`*${item.name}*\n₦${item.price}\n${item.description}\nQuantity: 1\n\nAdjust quantity or continue:`);
    msg.addInteractiveResponse({
      type: "button",
      body: { text: "Adjust or continue 👇" },
      action: {
        buttons: [
          { type: "reply", reply: { id: "decrease", title: "➖" } },
          { type: "reply", reply: { id: "increase", title: "➕" } },
          { type: "reply", reply: { id: "add_more", title: "➕ Add more" } },
          { type: "reply", reply: { id: "checkout", title: "✅ Checkout" } }
        ]
      }
    });

    return res.type("text/xml").send(twiml.toString());
  }

  // -------------------------------
  // QUANTITY ADJUSTMENT / ADD MORE / CHECKOUT
  // -------------------------------
  if (session.state === "adjusting_quantity") {
    let order_items = session.order_items;
    const currentItem = order_items.find(i => i.menuId === session.menuId);

    if (body === "increase") {
      currentItem.quantity += 1;
    } else if (body === "decrease") {
      currentItem.quantity = Math.max(1, currentItem.quantity - 1);
    } else if (body === "add_more") {
      // Return to menu selection
      await setState(from, "ordering", { restId: session.restId, order_items });
      const menu = RESTAURANTS[session.restId].menu;
      const msg = twiml.message("Select another item to add:");
      msg.addInteractiveResponse({
        type: "button",
        body: { text: "Choose a menu item 👇" },
        action: {
          buttons: Object.entries(menu).map(([id, item]) => ({
            type: "reply",
            reply: { id: `menu_${id}`, title: item.name }
          }))
        }
      });
      return res.type("text/xml").send(twiml.toString());
    } else if (body === "checkout") {
      // Show order summary
      await setState(from, "awaiting_payment", { restId: session.restId, order_items });
      const summary = generateOrderSummary({ restId: session.restId, order_items });
      twiml.message(`🧾 Your Order:\n${summary.items}\n\nTotal: ₦${summary.total}\n\nSend your *payment screenshot* to confirm.`);
      return res.type("text/xml").send(twiml.toString());
    }

    // Update state and re-show quantity buttons
    await setState(from, "adjusting_quantity", { restId: session.restId, menuId: session.menuId, order_items });
    const item = RESTAURANTS[session.restId].menu[session.menuId];
    const msg = twiml.message(`*${item.name}*\n₦${item.price}\nQuantity: ${currentItem.quantity}`);
    msg.addInteractiveResponse({
      type: "button",
      body: { text: "Adjust or continue 👇" },
      action: {
        buttons: [
          { type: "reply", reply: { id: "decrease", title: "➖" } },
          { type: "reply", reply: { id: "increase", title: "➕" } },
          { type: "reply", reply: { id: "add_more", title: "➕ Add more" } },
          { type: "reply", reply: { id: "checkout", title: "✅ Checkout" } }
        ]
      }
    });
    return res.type("text/xml").send(twiml.toString());
  }

  // -------------------------------
  // PAYMENT SCREENSHOT
  // -------------------------------
  if (session.state === "awaiting_payment") {
    if (!req.body.NumMedia || Number(req.body.NumMedia) === 0) {
      twiml.message("❗Please upload a *valid payment receipt screenshot*.");
      return res.type("text/xml").send(twiml.toString());
    }

    await setState(from, "payment_received", { restId: session.restId, order_items: session.order_items });
    twiml.message("✅ *Payment received!* Your order is being confirmed...");
    twiml.message("Your food is on the way 🚀🍽️");

    await clearState(from);
    return res.type("text/xml").send(twiml.toString());
  }

  // Default fallback
  twiml.message("I didn't understand that. Please start again by typing *Hi*.");
  return res.type("text/xml").send(twiml.toString());
});

// ===============================
// START SERVER
// ===============================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("Server running on port " + PORT));
