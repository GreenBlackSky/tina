/* Handy amounts for foods in the table, in grams: spoons, slices, pieces,
   glasses. Only a way of typing the amount — items are always saved in grams.
   Keys are the food table's (data/foods.ts). Typical values; check the label
   when it matters. */

export type Unit = [name: string, grams: number];

const SPOON = (tbsp: number, tsp = tbsp / 3): Unit[] => [
  ['tbsp', tbsp],
  ['tsp', Math.round(tsp * 10) / 10],
];
const PIECE = (grams: number): Unit[] => [['piece', grams]];
const SLICE = (grams: number): Unit[] => [['slice', grams]];
const GLASS = (grams = 250): Unit[] => [['glass', grams]];
const SCOOP = (grams = 30): Unit[] => [['scoop', grams]];

export const UNITS: Record<string, Unit[]> = {
  /* eggs and dairy */
  egg_boiled: [['egg', 50]],
  egg_fried: [['egg', 46]],
  egg_white: [['egg white', 33]],
  milk_whole: GLASS(),
  milk_2: GLASS(),
  milk_skim: GLASS(),
  kefir: GLASS(),
  oat_milk: GLASS(),
  soy_milk: GLASS(),
  almond_milk: GLASS(),
  cheddar: SLICE(20),
  mozzarella: [['ball', 125]],
  parmesan: SPOON(5),
  cream_cheese: SPOON(15),
  sour_cream: SPOON(15),
  heavy_cream: SPOON(15),
  butter: SPOON(14),
  cottage_cheese: SPOON(25),
  cottage_cheese_1: SPOON(25),
  greek_yogurt_0: SPOON(20),
  greek_yogurt_full: SPOON(20),
  ricotta: SPOON(15),
  whey_protein: SCOOP(),
  pea_protein: SCOOP(),

  /* bread and grains */
  bread_white: SLICE(30),
  bread_wholewheat: SLICE(32),
  bread_rye: SLICE(32),
  bread_sourdough: SLICE(35),
  bagel: PIECE(100),
  tortilla_flour: PIECE(45),
  tortilla_corn: PIECE(26),
  pita: PIECE(60),
  naan: PIECE(90),
  croissant: PIECE(57),
  rice_cakes: PIECE(9),
  oats_dry: SPOON(5),
  granola: SPOON(8),
  blini: PIECE(45),
  syrniki: PIECE(50),

  /* vegetables and fruit */
  potato_baked: PIECE(170),
  sweet_potato_baked: PIECE(150),
  tomato: PIECE(120),
  cucumber: PIECE(200),
  carrot: PIECE(60),
  onion: PIECE(110),
  bell_pepper: PIECE(120),
  avocado: PIECE(150),
  apple: PIECE(180),
  banana: PIECE(118),
  orange: PIECE(140),
  mandarin: PIECE(75),
  pear: PIECE(180),
  peach: PIECE(150),
  plum: PIECE(66),
  kiwi: PIECE(70),
  dates: PIECE(7),
  hummus: SPOON(15),

  /* nuts, seeds, spreads and oils */
  peanut_butter: SPOON(16),
  almond_butter: SPOON(16),
  nutella: SPOON(19),
  chia: SPOON(12),
  flaxseed: SPOON(10),
  sunflower_seeds: SPOON(9),
  pumpkin_seeds: SPOON(9),
  nutritional_yeast: SPOON(5),
  olive_oil: SPOON(13.5, 4.5),
  vegetable_oil: SPOON(13.6, 4.5),
  mayonnaise: SPOON(14),
  ketchup: SPOON(17),
  mustard: SPOON(15, 5),
  soy_sauce: SPOON(16),
  bbq_sauce: SPOON(17),
  pesto: SPOON(16),
  tomato_sauce: SPOON(16),
  dressing_creamy: SPOON(15),
  vinaigrette: SPOON(15),
  honey: SPOON(21, 7),
  sugar: SPOON(12.5, 4.2),
  jam: SPOON(20, 7),
  maple_syrup: SPOON(20),

  /* sweets and snacks */
  cookie: PIECE(16),
  donut: PIECE(52),
  muffin: PIECE(113),
  protein_bar: [['bar', 60]],
  granola_bar: [['bar', 30]],
  dark_chocolate: [['square', 10]],
  milk_chocolate: [['square', 10]],

  /* dishes and plant proteins */
  pizza_cheese: SLICE(107),
  pizza_pepperoni: SLICE(107),
  pizza_veggie: SLICE(107),
  burger: PIECE(220),
  sushi_roll: PIECE(25),
  sushi_veg: PIECE(25),
  falafel: PIECE(17),
  veggie_burger_soy: [['patty', 70]],
  plant_burger: [['patty', 113]],
  veggie_sausage: PIECE(50),

  /* drinks */
  orange_juice: GLASS(),
  apple_juice: GLASS(),
  cola: [['can', 330]],
  beer: [['bottle', 500]],
  wine: GLASS(150),
  coffee_black: [['cup', 240]],
  latte: [['cup', 240]],
};
