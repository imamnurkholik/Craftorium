// Data contoh dipakai hanya saat Supabase belum dikonfigurasi (mode demo / pratinjau lokal).
export const DEMO_CATEGORIES = [
  { slug: "kaos", name: "Kaos Custom", icon: "shirt" },
  { slug: "merchandise", name: "Merchandise", icon: "gift" },
  { slug: "gantungan", name: "Gantungan", icon: "key" },
  { slug: "mug", name: "Mug Custom", icon: "coffee" },
  { slug: "stiker", name: "Stiker", icon: "sticker" },
];

export const DEMO_ARTISANS = [
  { id: "a1", name: "Bandung Craft Studio", specialty: "Sablon Manual & Kaos Custom", location: "Bandung, Jawa Barat", bio: "Studio kustomisasi tekstil dengan sablon manual dan bahan cotton combed berkualitas.", verified: true },
  { id: "a2", name: "Tanah Liat Yogyakarta", specialty: "Keramik & Mug Handmade", location: "Yogyakarta", bio: "Pengrajin keramik tangan dengan sentuhan personal untuk setiap pesanan.", verified: true },
];

const A1 = { id: "a1", name: "Bandung Craft Studio" };
const A2 = { id: "a2", name: "Tanah Liat Yogyakarta" };

export const DEMO_PRODUCTS = [
  { id: "p1", name: "Kaos Oversized Artisan", description: "Kaos cotton combed 24s dengan sablon manual, bisa custom tulisan atau inisial.", price: 145000, category: "kaos", artisan: A1, variants: ["S", "M", "L", "XL"], variant_prices: { S: 145000, M: 145000, L: 150000, XL: 160000 }, rating: 4.9, featured: true, active: true, image_url: null },
  { id: "p2", name: "Kaos Boxy Fit", description: "Potongan boxy modern, nyaman dipakai harian, sablon sesuai desainmu.", price: 145000, category: "kaos", artisan: A1, variants: ["M", "L", "XL"], rating: 4.8, featured: false, active: true, image_url: null },
  { id: "p3", name: 'Mug Keramik Handmade "Earth"', description: "Mug keramik buatan tangan, finishing glossy, bisa ditambah nama.", price: 85000, category: "mug", artisan: A2, variants: ["250 ml", "350 ml"], variant_prices: { "250 ml": 85000, "350 ml": 98000 }, rating: 4.9, featured: true, active: true, image_url: null },
  { id: "p4", name: "Mug Floral Personalize", description: "Mug dengan motif floral dan inisial pilihanmu.", price: 85000, category: "mug", artisan: A2, variants: ["250 ml", "350 ml"], rating: 4.7, featured: false, active: true, image_url: null },
  { id: "p5", name: "Gantungan Akrilik Custom", description: "Gantungan kunci akrilik dengan cetak desain dua sisi.", price: 35000, category: "gantungan", artisan: A1, variants: ["4 cm", "6 cm"], rating: 4.8, featured: true, active: true, image_url: null },
  { id: "p6", name: "Photo Charm Resin", description: "Gantungan resin transparan dengan foto kesayanganmu.", price: 35000, category: "gantungan", artisan: A1, variants: ["Bulat", "Persegi"], rating: 4.8, featured: false, active: true, image_url: null },
  { id: "p7", name: "Stiker Holografik Die-Cut", description: "Stiker vinyl holografik dipotong mengikuti bentuk desain.", price: 25000, category: "stiker", artisan: A1, variants: ["5 cm", "8 cm"], rating: 4.9, featured: true, active: true, image_url: null },
  { id: "p8", name: "Lanyard Custom Print", description: "Tali lanyard dengan cetak full color untuk acara dan komunitas.", price: 30000, category: "merchandise", artisan: A1, variants: ["1,5 cm", "2 cm"], rating: 4.6, featured: false, active: true, image_url: null },
];
