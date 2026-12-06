// Heberle Lab Recipe Book — Bulgarian grocery list (Списък за пазаруване)
// Standalone shared list (separate from the main grocery list and the Costco list),
// backed by Firebase Firestore. Interface and item names: Bulgarian (default) / English.

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import {
  getFirestore, collection, addDoc, updateDoc, deleteDoc, doc,
  onSnapshot, query, orderBy, serverTimestamp, increment, writeBatch
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyD-ElHm_NAMab1OSOyZ6duDzRpw7uGb-NM",
  authDomain: "recipe-book-c45f2.firebaseapp.com",
  projectId: "recipe-book-c45f2",
  storageBucket: "recipe-book-c45f2.firebasestorage.app",
  messagingSenderId: "863240407393",
  appId: "1:863240407393:web:5da755904aa7ac5a165d20"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

const ITEMS_COLLECTION = "bgItems";
const LIST_COLLECTION = "bgList";
const PURCHASE_RETENTION_DAYS = 7;

var itemsCache = [];   // catalog saved in Firestore, kept live via onSnapshot
var listCache = [];    // current live list, kept live via onSnapshot

// ---------------------------------------------------------------------------
// Language: Bulgarian (default) / English
// ---------------------------------------------------------------------------
var currentLang = "bg";

var STRINGS = {
  bg: {
    pageTitle: "Списък за пазаруване",
    subtitle: "Споделен и синхронизиран веднага.",
    placeholder: "Добавете продукт…",
    toggleLabel: "Език",
    empty: "Списъкът е празен — добавете нещо по-горе.",
    allDone: "Всичко е купено — браво!",
    recentlyPurchased: "Наскоро купени",
    clearHistory: "Изчисти историята на покупките",
    remove: "Премахни",
    today: "Днес",
    yesterday: "Вчера",
    errPermission: "Не можа да се запише: Firestore блокира записа (permission-denied). Правилата за сигурност трябва да позволяват bgItems и bgList.",
    errGeneric: function (code) { return "Продуктът не можа да бъде запазен (" + code + "). Проверете връзката и опитайте отново."; },
    noMatches: function (q) { return "Няма съвпадения — натиснете Enter, за да добавите „" + q + "“ като нов продукт"; },
    bought: function (rel) { return "(купено " + rel + ")"; }
  },
  en: {
    pageTitle: "Grocery List",
    subtitle: "Shared and synced instantly.",
    placeholder: "Add an item…",
    toggleLabel: "Language",
    empty: "Nothing on the list yet — add something above.",
    allDone: "Nothing left to buy — nice work.",
    recentlyPurchased: "Recently Purchased",
    clearHistory: "Clear purchase history",
    remove: "Remove",
    today: "Today",
    yesterday: "Yesterday",
    errPermission: "Couldn't save: Firestore is blocking writes to the Bulgarian list collections (permission-denied). The security rules need to allow bgItems and bgList.",
    errGeneric: function (code) { return "Couldn't save the item (" + code + "). Check your connection and try again."; },
    noMatches: function (q) { return 'No matches — press Enter to add "' + q + '" as new'; },
    bought: function (rel) { return "(bought " + rel + ")"; }
  }
};

function t(key) { return STRINGS[currentLang][key]; }

// ---------------------------------------------------------------------------
// Categories (shop-order) and a built-in starter catalog of common items.
// Starter items are not stored in Firestore until someone actually adds them.
// ---------------------------------------------------------------------------
var CATEGORIES = [
  { key: "Produce", bg: "Плодове и зеленчуци" },
  { key: "Meat & Fish", bg: "Месо и риба" },
  { key: "Dairy & Eggs", bg: "Млечни продукти и яйца" },
  { key: "Bakery", bg: "Хляб и печива" },
  { key: "Pantry", bg: "Бакалия" },
  { key: "Frozen", bg: "Замразени храни" },
  { key: "Beverages", bg: "Напитки" },
  { key: "Snacks & Sweets", bg: "Закуски и сладки" },
  { key: "Household", bg: "За дома" },
  { key: "Personal Care", bg: "Лична хигиена" },
  { key: "Other", bg: "Други" }
];

function categoryLabel(key) {
  var cat = CATEGORIES.find(function (c) { return c.key === key; });
  if (!cat) return key;
  return currentLang === "bg" ? cat.bg : cat.key;
}

var STARTER_RAW = [
  // Produce
  ["Tomatoes", "Домати", "Produce"], ["Cucumbers", "Краставици", "Produce"],
  ["Potatoes", "Картофи", "Produce"], ["Onions", "Лук", "Produce"],
  ["Garlic", "Чесън", "Produce"], ["Carrots", "Моркови", "Produce"],
  ["Peppers", "Чушки", "Produce"], ["Lettuce", "Маруля", "Produce"],
  ["Cabbage", "Зеле", "Produce"], ["Zucchini", "Тиквички", "Produce"],
  ["Eggplant", "Патладжан", "Produce"], ["Mushrooms", "Гъби", "Produce"],
  ["Spinach", "Спанак", "Produce"], ["Parsley", "Магданоз", "Produce"],
  ["Dill", "Копър", "Produce"], ["Leeks", "Праз", "Produce"],
  ["Celery", "Целина", "Produce"], ["Beets", "Цвекло", "Produce"],
  ["Radishes", "Репички", "Produce"], ["Cauliflower", "Карфиол", "Produce"],
  ["Broccoli", "Броколи", "Produce"], ["Green beans", "Зелен фасул", "Produce"],
  ["Sweet potatoes", "Сладки картофи", "Produce"], ["Avocado", "Авокадо", "Produce"],
  ["Apples", "Ябълки", "Produce"], ["Bananas", "Банани", "Produce"],
  ["Oranges", "Портокали", "Produce"], ["Lemons", "Лимони", "Produce"],
  ["Grapes", "Грозде", "Produce"], ["Strawberries", "Ягоди", "Produce"],
  ["Watermelon", "Диня", "Produce"], ["Pears", "Круши", "Produce"],
  ["Peaches", "Праскови", "Produce"],
  // Meat & fish
  ["Chicken breast", "Пилешки гърди", "Meat & Fish"], ["Chicken legs", "Пилешки бутчета", "Meat & Fish"],
  ["Ground meat", "Кайма", "Meat & Fish"], ["Pork", "Свинско месо", "Meat & Fish"],
  ["Beef", "Телешко месо", "Meat & Fish"], ["Sausages", "Наденици", "Meat & Fish"],
  ["Salami", "Салам", "Meat & Fish"], ["Ham", "Шунка", "Meat & Fish"],
  ["Bacon", "Бекон", "Meat & Fish"], ["Fish", "Риба", "Meat & Fish"],
  ["Salmon", "Сьомга", "Meat & Fish"], ["Canned tuna", "Риба тон (консерва)", "Meat & Fish"],
  // Dairy & eggs
  ["Milk", "Прясно мляко", "Dairy & Eggs"], ["Eggs", "Яйца", "Dairy & Eggs"],
  ["Butter", "Масло", "Dairy & Eggs"], ["Yogurt", "Кисело мляко", "Dairy & Eggs"],
  ["White brined cheese", "Бяло саламурено сирене", "Dairy & Eggs"], ["Yellow cheese (kashkaval)", "Кашкавал", "Dairy & Eggs"],
  ["Sour cream", "Заквасена сметана", "Dairy & Eggs"], ["Heavy cream", "Течна сметана", "Dairy & Eggs"],
  ["Cottage cheese", "Извара", "Dairy & Eggs"], ["Mozzarella", "Моцарела", "Dairy & Eggs"],
  ["Parmesan", "Пармезан", "Dairy & Eggs"],
  // Bakery
  ["Bread", "Хляб", "Bakery"], ["Bread rolls", "Хлебчета", "Bakery"], ["Tortillas", "Тортили", "Bakery"],
  // Pantry
  ["Flour", "Брашно", "Pantry"], ["Sugar", "Захар", "Pantry"], ["Salt", "Сол", "Pantry"],
  ["Rice", "Ориз", "Pantry"], ["Pasta", "Макаронени изделия", "Pantry"], ["Spaghetti", "Спагети", "Pantry"],
  ["Sunflower oil", "Слънчогледово олио", "Pantry"], ["Olive oil", "Зехтин", "Pantry"],
  ["Vinegar", "Оцет", "Pantry"], ["Lentils", "Леща", "Pantry"],
  ["Dried beans", "Боб", "Pantry"], ["Chickpeas", "Нахут", "Pantry"],
  ["Canned tomatoes", "Консервирани домати", "Pantry"], ["Tomato paste", "Доматено пюре", "Pantry"],
  ["Honey", "Мед", "Pantry"], ["Jam", "Сладко", "Pantry"], ["Oats", "Овесени ядки", "Pantry"],
  ["Cornflakes", "Корнфлейкс", "Pantry"], ["Black pepper", "Черен пипер", "Pantry"],
  ["Paprika", "Червен пипер", "Pantry"], ["Savory (chubritsa)", "Чубрица", "Pantry"],
  ["Cumin", "Кимион", "Pantry"], ["Baking powder", "Бакпулвер", "Pantry"],
  ["Baking soda", "Сода бикарбонат", "Pantry"], ["Vanilla", "Ванилия", "Pantry"],
  ["Walnuts", "Орехи", "Pantry"], ["Sunflower seeds", "Слънчогледови семки", "Pantry"],
  ["Peanut butter", "Фъстъчено масло", "Pantry"], ["Coffee", "Кафе", "Pantry"], ["Tea", "Чай", "Pantry"],
  ["Lyutenitsa", "Лютеница", "Pantry"], ["Pickles", "Туршия", "Pantry"], ["Olives", "Маслини", "Pantry"],
  ["Ketchup", "Кетчуп", "Pantry"], ["Mayonnaise", "Майонеза", "Pantry"], ["Mustard", "Горчица", "Pantry"],
  // Frozen
  ["Frozen vegetables", "Замразени зеленчуци", "Frozen"], ["Frozen fruit", "Замразени плодове", "Frozen"],
  ["Ice cream", "Сладолед", "Frozen"], ["Frozen pizza", "Замразена пица", "Frozen"],
  // Beverages
  ["Water", "Вода", "Beverages"], ["Mineral water", "Минерална вода", "Beverages"],
  ["Juice", "Сок", "Beverages"], ["Beer", "Бира", "Beverages"], ["Wine", "Вино", "Beverages"],
  ["Ayran", "Айрян", "Beverages"], ["Soda", "Газирана напитка", "Beverages"],
  // Snacks & sweets
  ["Chocolate", "Шоколад", "Snacks & Sweets"], ["Biscuits", "Бисквити", "Snacks & Sweets"],
  ["Chips", "Чипс", "Snacks & Sweets"], ["Nuts", "Ядки", "Snacks & Sweets"], ["Wafers", "Вафли", "Snacks & Sweets"],
  // Household
  ["Toilet paper", "Тоалетна хартия", "Household"], ["Paper towels", "Кухненска ролка", "Household"],
  ["Dish soap", "Препарат за съдове", "Household"], ["Laundry detergent", "Прах за пране", "Household"],
  ["Fabric softener", "Омекотител", "Household"], ["Trash bags", "Торби за боклук", "Household"],
  ["Sponges", "Гъби за съдове", "Household"], ["Aluminum foil", "Алуминиево фолио", "Household"],
  ["Baking paper", "Хартия за печене", "Household"], ["Cleaning spray", "Почистващ препарат", "Household"],
  ["Batteries", "Батерии", "Household"], ["Light bulbs", "Крушки", "Household"],
  // Personal care
  ["Toothpaste", "Паста за зъби", "Personal Care"], ["Shampoo", "Шампоан", "Personal Care"],
  ["Soap", "Сапун", "Personal Care"], ["Deodorant", "Дезодорант", "Personal Care"],
  ["Tissues", "Хартиени кърпички", "Personal Care"]
];

var STARTER = STARTER_RAW.map(function (r) {
  return { id: null, name: r[0], nameBg: r[1], category: r[2], useCount: 0, starter: true };
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function esc(s) {
  var div = document.createElement("div");
  div.textContent = s == null ? "" : String(s);
  return div.innerHTML;
}

function lower(s) { return (s || "").toLowerCase(); }

// Show the name in the chosen language, falling back to the other one.
function itemName(i) {
  var en = i.name || "";
  var bg = i.nameBg || "";
  return currentLang === "bg" ? (bg || en) : (en || bg);
}

// Saved catalog items plus any starter items that haven't been saved yet.
function fullCatalog() {
  var seenEn = {};
  var seenBg = {};
  itemsCache.forEach(function (i) {
    if (i.name) seenEn[lower(i.name)] = true;
    if (i.nameBg) seenBg[lower(i.nameBg)] = true;
  });
  var extra = STARTER.filter(function (s) {
    return !seenEn[lower(s.name)] && !seenBg[lower(s.nameBg)];
  });
  return itemsCache.concat(extra);
}

function findExactMatch(text) {
  var q = lower(text.trim());
  return fullCatalog().find(function (i) {
    return lower(i.name) === q || lower(i.nameBg) === q;
  }) || null;
}

// --- language toggle (also switches the interface text) ---
var langToggle = document.getElementById("rb-bg-lang-toggle");

function applyStaticText() {
  document.documentElement.lang = currentLang;
  document.title = t("pageTitle") + " · Heberle Lab";
  document.querySelectorAll("[data-i18n]").forEach(function (el) {
    el.textContent = t(el.dataset.i18n);
  });
  if (addInput) addInput.placeholder = t("placeholder");
  if (langToggle) langToggle.setAttribute("aria-label", t("toggleLabel"));
}

if (langToggle) {
  langToggle.querySelectorAll("[data-ing-lang]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      langToggle.querySelectorAll("[data-ing-lang]").forEach(function (b) { b.classList.remove("is-active"); });
      btn.classList.add("is-active");
      currentLang = btn.dataset.ingLang;
      applyStaticText();
      hideResults();
      renderList();
    });
  });
}

// --- add-item form + autocomplete ---
var addInput = document.getElementById("rb-bg-add-input");
var addResults = document.getElementById("rb-bg-add-results");
var addForm = document.getElementById("rb-bg-add-form");
var currentMatches = [];

// `match` is a catalog entry (saved or starter) or null for a brand-new item.
async function addEntry(match, text) {
  var itemId, rec;

  if (match && match.id) {
    itemId = match.id;
    rec = match;
    updateDoc(doc(db, ITEMS_COLLECTION, match.id), { useCount: increment(1) }).catch(function () {});
  } else {
    var data;
    if (match) {
      data = { name: match.name, nameBg: match.nameBg || null, category: match.category || null, useCount: 1 };
    } else if (/[Ѐ-ӿ]/.test(text)) {
      data = { name: null, nameBg: text, category: null, useCount: 1 };
    } else {
      data = { name: text, nameBg: null, category: null, useCount: 1 };
    }
    var newItemRef = await addDoc(collection(db, ITEMS_COLLECTION), data);
    itemId = newItemRef.id;
    rec = data;
  }

  await addDoc(collection(db, LIST_COLLECTION), {
    itemId: itemId,
    name: rec.name || null,
    nameBg: rec.nameBg || null,
    category: rec.category || null,
    note: null,
    checked: false,
    createdAt: serverTimestamp()
  });

  if (addInput) addInput.value = "";
  hideResults();
}

async function addItemToList(rawName) {
  var text = rawName.trim();
  if (!text) return;
  await addEntry(findExactMatch(text), text);
}

function showError(err) {
  console.error("Bulgarian list error:", err);
  var code = err && err.code ? err.code : "error";
  var msg = (code === "permission-denied") ? t("errPermission") : t("errGeneric")(code);
  if (addResults) {
    addResults.innerHTML = '<div class="rb-search-empty" style="color: var(--rb-red);">' + esc(msg) + '</div>';
    addResults.hidden = false;
  }
}

function hideResults() {
  if (addResults) {
    addResults.hidden = true;
    addResults.innerHTML = "";
  }
}

function renderAutocomplete(qstr) {
  if (!addResults) return;
  var q = lower(qstr.trim());
  if (!q) { hideResults(); return; }

  currentMatches = fullCatalog()
    .filter(function (i) { return lower(i.name).indexOf(q) > -1 || lower(i.nameBg).indexOf(q) > -1; })
    .sort(function (a, b) { return (b.useCount || 0) - (a.useCount || 0); })
    .slice(0, 8);

  if (!currentMatches.length) {
    addResults.innerHTML = '<div class="rb-search-empty">' + esc(t("noMatches")(qstr.trim())) + '</div>';
    addResults.hidden = false;
    return;
  }

  addResults.innerHTML = currentMatches.map(function (m, idx) {
    return '<button type="button" class="rb-search-result" data-idx="' + idx + '">' +
      '<span class="rb-search-result-title">' + esc(itemName(m)) + '</span>' +
      (m.category ? '<span class="rb-search-result-cat">' + esc(categoryLabel(m.category)) + '</span>' : '') +
      '</button>';
  }).join("");
  addResults.hidden = false;

  addResults.querySelectorAll("[data-idx]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var entry = currentMatches[parseInt(btn.dataset.idx, 10)];
      if (entry) addEntry(entry, null).catch(showError);
    });
  });
}

if (addInput) {
  addInput.addEventListener("input", function () {
    renderAutocomplete(addInput.value);
  });
  addInput.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      hideResults();
      addInput.blur();
    }
  });
  document.addEventListener("click", function (e) {
    if (addResults && !addResults.contains(e.target) && e.target !== addInput) {
      hideResults();
    }
  });
}

if (addForm) {
  addForm.addEventListener("submit", function (e) {
    e.preventDefault();
    if (addInput) addItemToList(addInput.value).catch(showError);
  });
}

// --- toggle / delete / clear-checked ---
function toggleChecked(id, checked, itemId) {
  updateDoc(doc(db, LIST_COLLECTION, id), {
    checked: checked,
    checkedAt: checked ? serverTimestamp() : null
  }).catch(function () {});
  if (checked && itemId) {
    updateDoc(doc(db, ITEMS_COLLECTION, itemId), { lastPurchasedAt: serverTimestamp() }).catch(function () {});
  }
}

function deleteItem(id) {
  deleteDoc(doc(db, LIST_COLLECTION, id)).catch(function () {});
}

async function clearChecked() {
  var checkedItems = listCache.filter(function (i) { return i.checked; });
  if (!checkedItems.length) return;
  var batch = writeBatch(db);
  checkedItems.forEach(function (i) {
    batch.delete(doc(db, LIST_COLLECTION, i.id));
  });
  await batch.commit();
}

// --- rendering the list ---
var listRoot = document.getElementById("rb-bg-list-root");

function relativeTime(date) {
  var diffDays = Math.floor((Date.now() - date.getTime()) / (24 * 60 * 60 * 1000));
  var bg = currentLang === "bg";
  if (diffDays <= 0) return bg ? "днес" : "today";
  if (diffDays === 1) return bg ? "вчера" : "yesterday";
  if (diffDays < 7) return bg ? "преди " + diffDays + " дни" : diffDays + " days ago";
  if (diffDays < 14) return bg ? "преди 1 седмица" : "1 week ago";
  if (diffDays < 30) {
    var w = Math.floor(diffDays / 7);
    return bg ? "преди " + w + " седмици" : w + " weeks ago";
  }
  if (diffDays < 60) return bg ? "преди 1 месец" : "1 month ago";
  var m = Math.floor(diffDays / 30);
  return bg ? "преди " + m + " месеца" : m + " months ago";
}

function renderRow(i) {
  var lastPurchasedHint = "";
  if (!i.checked && i.itemId) {
    var catalogItem = itemsCache.find(function (x) { return x.id === i.itemId; });
    if (catalogItem && catalogItem.lastPurchasedAt && catalogItem.lastPurchasedAt.toDate) {
      lastPurchasedHint = '<span class="rb-grocery-note">' + esc(t("bought")(relativeTime(catalogItem.lastPurchasedAt.toDate()))) + '</span>';
    }
  }

  return '<li class="rb-ingredient rb-grocery-item' + (i.checked ? ' is-checked' : '') + '">' +
    '<input type="checkbox" class="rb-grocery-checkbox" data-id="' + i.id + '" data-item-id="' + (i.itemId || "") + '"' + (i.checked ? ' checked' : '') + '>' +
    '<span class="rb-grocery-name">' + esc(itemName(i)) + '</span>' +
    (i.note ? '<span class="rb-grocery-note">' + esc(i.note) + '</span>' : '') +
    lastPurchasedHint +
    '<button type="button" class="rb-grocery-delete" data-id="' + i.id + '" aria-label="' + esc(t("remove")) + '">×</button>' +
    '</li>';
}

function dayKey(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function dayLabel(d) {
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  var yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  var dd = new Date(d);
  dd.setHours(0, 0, 0, 0);
  if (dd.getTime() === today.getTime()) return t("today");
  if (dd.getTime() === yesterday.getTime()) return t("yesterday");
  return dd.toLocaleDateString(currentLang === "bg" ? "bg-BG" : undefined, { weekday: "short", month: "short", day: "numeric" });
}

async function purgeOldPurchases() {
  var cutoff = Date.now() - PURCHASE_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  var stale = listCache.filter(function (i) {
    return i.checked && i.checkedAt && i.checkedAt.toDate && i.checkedAt.toDate().getTime() < cutoff;
  });
  if (!stale.length) return;
  var batch = writeBatch(db);
  stale.forEach(function (i) {
    batch.delete(doc(db, LIST_COLLECTION, i.id));
  });
  await batch.commit();
}

function categoryRank(key) {
  var idx = CATEGORIES.findIndex(function (c) { return c.key === key; });
  return idx === -1 ? CATEGORIES.length - 1.5 : idx; // unknown categories go just before "Other"
}

function renderList() {
  if (!listRoot) return;

  if (!listCache.length) {
    listRoot.innerHTML = '<p class="rb-grocery-empty">' + esc(t("empty")) + '</p>';
    return;
  }

  var unchecked = listCache.filter(function (i) { return !i.checked; });
  var checked = listCache.filter(function (i) { return i.checked; });

  var byCategory = {};
  unchecked.forEach(function (i) {
    var cat = i.category || "Other";
    if (!byCategory[cat]) byCategory[cat] = [];
    byCategory[cat].push(i);
  });

  var categories = Object.keys(byCategory).sort(function (a, b) {
    return categoryRank(a) - categoryRank(b) || a.localeCompare(b);
  });

  var html = "";

  if (!unchecked.length) {
    html += '<p class="rb-grocery-empty">' + esc(t("allDone")) + '</p>';
  }

  categories.forEach(function (cat) {
    var items = byCategory[cat];
    html += '<details class="rb-category" open>';
    html += '<summary class="rb-category-summary">' + esc(categoryLabel(cat)) + ' <span class="rb-category-count">(' + items.length + ')</span></summary>';
    html += '<ul class="rb-ingredient-list">';
    items.forEach(function (i) { html += renderRow(i); });
    html += '</ul></details>';
  });

  if (checked.length) {
    var cutoff = Date.now() - PURCHASE_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    var visibleChecked = checked.filter(function (i) {
      var d = i.checkedAt && i.checkedAt.toDate ? i.checkedAt.toDate() : new Date();
      return d.getTime() >= cutoff;
    });

    if (visibleChecked.length) {
      var byDay = {};
      visibleChecked.forEach(function (i) {
        var d = i.checkedAt && i.checkedAt.toDate ? i.checkedAt.toDate() : new Date();
        var key = dayKey(d);
        if (!byDay[key]) byDay[key] = { label: dayLabel(d), items: [] };
        byDay[key].items.push(i);
      });
      var dayKeys = Object.keys(byDay).sort().reverse();

      html += '<details class="rb-category">';
      html += '<summary class="rb-category-summary">' + esc(t("recentlyPurchased")) + ' <span class="rb-category-count">(' + visibleChecked.length + ')</span></summary>';
      dayKeys.forEach(function (key) {
        var group = byDay[key];
        group.items.sort(function (a, b) {
          var ta = a.checkedAt && a.checkedAt.toDate ? a.checkedAt.toDate().getTime() : 0;
          var tb = b.checkedAt && b.checkedAt.toDate ? b.checkedAt.toDate().getTime() : 0;
          return tb - ta;
        });
        html += '<h3 class="rb-section-title">' + esc(group.label) + '</h3>';
        html += '<ul class="rb-ingredient-list">';
        group.items.forEach(function (i) { html += renderRow(i); });
        html += '</ul>';
      });
      html += '<button type="button" class="rb-reset-btn" id="rb-bg-clear-checked-dyn" style="margin-top:0.75rem;">' + esc(t("clearHistory")) + '</button>';
      html += '</details>';
    }
  }

  listRoot.innerHTML = html;

  listRoot.querySelectorAll(".rb-grocery-checkbox").forEach(function (cb) {
    cb.addEventListener("change", function () {
      toggleChecked(cb.dataset.id, cb.checked, cb.dataset.itemId || null);
    });
  });
  listRoot.querySelectorAll(".rb-grocery-delete").forEach(function (btn) {
    btn.addEventListener("click", function () {
      deleteItem(btn.dataset.id);
    });
  });
  var dynClear = document.getElementById("rb-bg-clear-checked-dyn");
  if (dynClear) dynClear.addEventListener("click", clearChecked);
}

// --- live listeners ---
applyStaticText();

onSnapshot(collection(db, ITEMS_COLLECTION), function (snapshot) {
  itemsCache = snapshot.docs.map(function (d) {
    return Object.assign({ id: d.id }, d.data());
  });
  renderList();
}, showError);

onSnapshot(query(collection(db, LIST_COLLECTION), orderBy("createdAt")), function (snapshot) {
  listCache = snapshot.docs.map(function (d) {
    return Object.assign({ id: d.id }, d.data());
  });
  purgeOldPurchases().catch(function () {});
  renderList();
}, showError);
