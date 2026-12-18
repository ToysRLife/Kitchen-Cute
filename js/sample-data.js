/* Sample data for "Try with sample data". It stays in the page and is never saved.
 * Prices here are made up for the demo; real ones come from Claude checking each site.
 */
window.KC_DEFAULT_SITES = [
  { id: "bigbasket", name: "BigBasket", url: "https://www.bigbasket.com", cartUrl: "https://www.bigbasket.com/basket/", on: true },
  { id: "dmart", name: "DMart Ready", url: "https://www.dmart.in", cartUrl: "https://www.dmart.in/cart", on: true },
  { id: "amazon", name: "Amazon (Fresh)", url: "https://www.amazon.in", cartUrl: "https://www.amazon.in/gp/cart/view.html", on: true },
  { id: "flipkart", name: "Flipkart (Grocery / Minutes)", url: "https://www.flipkart.com", cartUrl: "https://www.flipkart.com/viewcart", on: true },
  { id: "jiomart", name: "JioMart", url: "https://www.jiomart.com", cartUrl: "https://www.jiomart.com/checkout/cart", on: true, note: "Milkbasket's service was folded into JioMart in 2023." },
  { id: "milkbasket", name: "Milkbasket", url: "https://www.milkbasket.com", cartUrl: "", on: false, note: "Merged into JioMart; turn on only if it still delivers to you." },
  { id: "blinkit", name: "Blinkit", url: "https://blinkit.com", cartUrl: "", on: false },
  { id: "zepto", name: "Zepto", url: "https://www.zeptonow.com", cartUrl: "", on: false },
  { id: "instamart", name: "Swiggy Instamart", url: "https://www.swiggy.com/instamart", cartUrl: "", on: false }
];

(function () {
  const asked = "2026-12-18T12:30:00.000Z";
  const p = (product, size, price, mrp, unitPrice, unitLabel) => ({ product, size, price, mrp, unitPrice, unitLabel, url: "", stock: true, note: "" });
  const none = (note) => ({ stock: false, note });
  window.KC_SAMPLE = {
    settings: { pincode: "560034", sites: window.KC_DEFAULT_SITES },
    list: {
      requestedAt: asked,
      items: [
        { id: "s1", name: "Amul Taaza milk 1 L", qty: 2, pick: null },
        { id: "s2", name: "Aashirvaad atta 5 kg", qty: 1, pick: null },
        { id: "s3", name: "Tata Sampann toor dal 1 kg", qty: 1, pick: null },
        { id: "s4", name: "Eggs 12 pcs", qty: 1, pick: null },
        { id: "s5", name: "Onion 1 kg", qty: 2, pick: null }
      ]
    },
    prices: {
      checkedAt: "2026-12-18T12:40:00.000Z", pincode: "560034", forRequest: asked,
      siteNotes: { dmart: "Free delivery above ₹999", bigbasket: "₹30 delivery below ₹200" },
      results: {
        s1: { bigbasket: p("Amul Taaza Toned Milk", "1 L", 56, 56, 56, "L"), jiomart: p("Amul Taaza Toned Milk", "1 L", 54, 56, 54, "L"), dmart: none("out of stock"), amazon: none("not found"), flipkart: p("Amul Taaza Toned Milk", "1 L", 56, 56, 56, "L") },
        s2: { bigbasket: p("Aashirvaad Shudh Chakki Atta", "5 kg", 265, 310, 53, "kg"), dmart: p("Aashirvaad Atta", "5 kg", 249, 310, 49.8, "kg"), amazon: p("Aashirvaad Atta", "5 kg", 258, 310, 51.6, "kg"), flipkart: p("Aashirvaad Atta", "5 kg", 262, 310, 52.4, "kg"), jiomart: p("Aashirvaad Atta", "5 kg", 255, 310, 51, "kg") },
        s3: { bigbasket: p("Tata Sampann Toor Dal", "1 kg", 189, 225, 189, "kg"), amazon: p("Tata Sampann Toor Dal", "1 kg", 179, 225, 179, "kg"), flipkart: p("Tata Sampann Toor Dal", "1 kg", 182, 225, 182, "kg"), dmart: p("Tata Sampann Toor Dal", "1 kg", 176, 225, 176, "kg"), jiomart: none("not found") },
        s4: { bigbasket: p("Fresho Farm Eggs", "12 pcs", 96, 102, 8, "egg"), jiomart: p("Farm Fresh Eggs", "12 pcs", 89, 99, 7.42, "egg"), dmart: p("Eggs Regular", "12 pcs", 84, 90, 7, "egg"), amazon: none("not found"), flipkart: none("not found") },
        s5: { bigbasket: p("Fresho Onion", "1 kg", 42, 52, 42, "kg"), jiomart: p("Onion", "1 kg", 39, 50, 39, "kg"), dmart: p("Onion", "1 kg", 36, 45, 36, "kg"), amazon: p("Fresh Onion", "1 kg", 44, 55, 44, "kg"), flipkart: none("not found") }
      }
    },
    orders: null,
    carts: null
  };
})();
