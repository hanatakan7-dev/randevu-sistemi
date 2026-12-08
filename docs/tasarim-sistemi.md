# Tasarım Sistemi

Randevu sisteminin tasarımı için tek kaynak. Bütün değerler `public/css/tokens.css` içinde
CSS değişkeni olarak tanımlıdır. Bileşen dosyalarında renk, boyut ya da gölge değeri doğrudan yazılmaz,
yalnızca buradaki semantik değişkenler kullanılır.

> Sürüm 2 (28.11.2026): İlk sürüm `better-colors`, `better-typography`, `better-layout` ve `better-ui`
> becerileriyle çıkarıldı; sonra **ui-ux-pro-max** (v2.15.0) ile gözden geçirildi. Sonuçlar aşağıdaki
> "ui-ux-pro-max incelemesi" bölümünde.

## ui-ux-pro-max incelemesi

Sorgular yalnız genel terimlerle yapıldı (proje verisi gönderilmedi): `--design-system` (randevu,
resmî hizmet ofisi), `--domain color` (lacivert-altın, güven), `--domain typography` (resmî, Kiril destekli),
`--domain ux` (çok adımlı form, canlı durum duyurusu, devre dışı düğme, yükleniyor geri bildirimi) ve
uygulama öncesi kontrol listesi (`references/pro-rules.md`).

| Öneri | Karar | Gerekçe |
|---|---|---|
| Palet: "Legal Services — authority navy + trust gold" (`#1E3A8A` + `#B45309`) | **Doğrulandı**, mevcut palet korunur | Aynı rol dağılımı: lacivert otorite/eylem, altın güven vurgusu. Bizim lacivert (`#13284d`) daha koyu ve beyazla 14.6:1. |
| Palet: `--design-system` çıktısı gök mavisi `#0284C7` + yeşil | **Uygulanmadı** | Lacivert + altın kullanıcı şartı. Ayrıca önerilen "mavi üstünde siyah metin" eşleşmesi kurumsal görünümle uyuşmuyor. |
| Yazı: EB Garamond (başlık) + Lato (gövde), "legal, formal, government" | **Kısmen uygulandı**: EB Garamond yalnız sayfa başlıkları (`.t-title-lg`) ve yazı-logoda | Resmî, güven veren ofis görünümünü güçlendiriyor. Garamond'un `latin-ext` ve `cyrillic` alt kümeleri Türkmence (ň ý ž ä) ve Rusça harfleri kapsıyor (test: `/yazi-testi`). |
| Gövde yazısı Lato | **Uygulanmadı**, gövde Inter kalır | Lato'da Kiril harfi yok; Rusça metin yedek fonta düşerdi. Inter küçük boyutta ve sayılarda daha okunaklı. |
| Google Fonts bağlantısıyla yükleme | **Uygulanmadı** | Yazı tipleri bilgisayardan sunulur (`@fontsource-variable/eb-garamond`); dış bağlantı ve kişisel veri sızıntısı yok, internet olmadan da çalışır. |
| Stil: "Soft UI Evolution" (ölçülü gölge, 200–300 ms geçiş, görünür odak) | **Zaten uyumlu** | İki katmanlı yumuşak gölge, 120/200/320 ms süreler, 2 px odak halkası. Karmaşık gölge ve 3B efekt yok (önerinin "kaçının" listesi). |
| Kalıp: 3 adımlı huni, ilerleme göstergesi | **Zaten uyumlu** | Hizmet → saat → bilgiler, "Adım 1 / 3" çubuğu. Önerideki "adım başına kırmızı/turuncu/yeşil" renklendirme uygulanmadı: renk tek anlam taşımalı (better-colors). |
| Dokunma hedefi en az 44×44 (iOS) / 48 dp (Android) | **Uygulandı** | Küçük düğmeler (`.btn--sm`) ve panel filtreleri 40 → 44 px. Ana kontroller 48 px. |
| Dokunmatikte basılı geri bildirimi (80–150 ms) | **Uygulandı** | Bütün düğme, hizmet kartı, saat ve gün düğmelerine `:active` rengi; yerleşim kaymaz. |
| İkon boyutları değişken olarak tanımlansın | **Uygulandı** | `--icon-sm` 16, `--icon-md` 20, `--icon-lg` 24 px. Tek ikon ailesi, 1.6 px çizgi, dış hat stili. |
| Canlı değişimde tek, anlamlı duyuru | **Uygulandı** | Seçilen saat başkası tarafından alınınca tek bir uyarı duyurulur: "Seçtiğiniz saat az önce doldu. Başka bir saat seçin." Diğer saatlerin boş/dolu değişimi sessizce yansır. |
| Gönder düğmesi önceden devre dışı olmasın, istek sürerken kilitlensin | **Zaten uyumlu** | Doğrulama tıklamada; istek sürerken düğme kilitli ve dönen gösterge var. |
| Koyu mod | **Bilinçli olarak yok** | Müşteri ve panel tek açık tema (ilke 5). |

## İlkeler

1. **Resmî ve güven veren.** Bir devlet dairesi kadar düzenli, bir özel ofis kadar sıcak. Dekoratif efekt,
   gradyan yığını, emoji yok.
2. **Lacivert taşır, altın işaret eder.** Arayüzün çoğu açık nötr zemin ve lacivert metindir. Altın yalnızca
   koyu (lacivert) yüzeylerde vurgu için kullanılır: randevu kodu, logo çizgisi, yeni gelen randevu vurgusu.
3. **Her ekranda tek ana eylem.** Dolu lacivert buton bir görünümde bir kez bulunur.
4. **Uzun metne hazır.** Rusça ve Türkmence metinler Türkçeden %30'a kadar uzun olabilir. Sabit genişlik ve
   yükseklik yok; satırlar kayar.
5. **Tek görünüm.** Müşteri ve personel ekranları açık temalıdır; koyu yüzey yalnız başlık şeridi ve kod kutusudur. Sistem
   koyu modu takip edilmez; ofis kimliği her cihazda aynı görünür.

## Renkler

### Ham değerler (primitives)

| Değişken | Değer | Kullanım yeri |
|---|---|---|
| `--navy-1` | `#f5f7fb` | Sayfa zemini |
| `--navy-2` | `#eef2f8` | İnce zemin, satır üzeri |
| `--navy-3` | `#e3e9f3` | Bileşen zemini (seçili olmayan çip) |
| `--navy-4` | `#d5deec` | Bileşen üzeri (hover) |
| `--navy-6` | `#c9d3e3` | İnce kenarlık, ayırıcı |
| `--navy-8` | `#7d8aa3` | Form alanı kenarlığı (3.48:1, beyaz üstünde) |
| `--navy-9` | `#13284d` | Dolu buton, marka |
| `--navy-10` | `#0f1f3d` | Dolu buton üzeri, koyu yüzey (başlık, kod kutusu) |
| `--navy-11` | `#4a5a75` | İkincil metin |
| `--navy-12` | `#0f1f3d` | Birincil metin |
| `--gold-9` | `#d4af37` | Koyu yüzeyde vurgu |
| `--gold-10` | `#e0bd4a` | Koyu yüzeyde vurgu, büyük kod |
| `--gold-11` | `#8a6a12` | Açık yüzeyde altın metin (ender) |
| `--gold-2` | `#fbf6e6` | Altın ince zemin |

Nötr ramp laciverde hafif çalan soğuk gridir. Ayrı bir gri ramp tutulmaz.

### Durum renkleri

| Rol | Metin | İnce zemin | Dolu |
|---|---|---|---|
| Başarılı (geldi, tamamlandı) | `#1d6b40` | `#eaf5ee` | `#1f6f43` |
| Uyarı (gecikti, onay bekliyor) | `#8a5200` | `#fdf3e1` | `#9a5b00` |
| Tehlike (hata, iptal, yedek başarısız) | `#b42318` | `#fdecea` | `#b42318` |
| Bilgi (bekliyor) | `#13284d` | `#e3e9f3` | `#13284d` |

Renk hiçbir zaman tek başına anlam taşımaz; her durum etiketinde yazı ve gerektiğinde ikon bulunur.

### Ölçülmüş kontrast (WCAG 2, `scripts/` altındaki hesapla)

| Ön plan / Arka plan | Oran | Gereken |
|---|---|---|
| Birincil metin `#0f1f3d` / beyaz | 16.36 | 4.5 |
| İkincil metin `#4a5a75` / beyaz | 6.98 | 4.5 |
| İkincil metin `#4a5a75` / sayfa `#f5f7fb` | 6.50 | 4.5 |
| Beyaz / dolu buton `#13284d` | 14.60 | 4.5 |
| Form kenarlığı `#7d8aa3` / beyaz | 3.48 | 3.0 (bileşen) |
| Altın `#d4af37` / lacivert `#0f1f3d` | 7.78 | 4.5 |
| Açık metin `#c9d3e3` / lacivert `#0f1f3d` | 10.84 | 4.5 |
| Başarılı metin / ince zemin | 5.82 | 4.5 |
| Uyarı metin / ince zemin | 5.80 | 4.5 |
| Tehlike metin / ince zemin | 5.75 | 4.5 |
| Altın metin `#8a6a12` / beyaz | 5.06 | 4.5 |

### Semantik değişkenler (bileşenler yalnızca bunları kullanır)

```
--color-bg-page  --color-bg-surface  --color-bg-sunken  --color-bg-subtle  --color-bg-hover
--color-bg-inverse (lacivert yüzey)
--color-text-primary  --color-text-secondary  --color-text-disabled  --color-text-inverse
--color-text-inverse-secondary  --color-text-highlight (altın, sadece koyu yüzeyde)
--color-border-subtle  --color-border  --color-border-strong  --color-border-focus  --color-separator
--color-accent-solid  --color-accent-solid-hover  --color-accent-subtle  --color-accent-text
--color-success-*  --color-warning-*  --color-danger-*   (subtle, border, solid, text)
```

## Yazı tipi

- **Gövde ve arayüz:** Inter (değişken, `@fontsource-variable/inter`), `--font-sans`. Formlar, düğmeler,
  tablolar, randevu kodları ve saatler.
- **Başlık:** EB Garamond (değişken, `@fontsource-variable/eb-garamond`), `--font-display`. Yalnız sayfa
  başlıkları (`.t-title-lg`, ağırlık 600) ve yazı-logo. Kodlarda, sayılarda ve 18 px altında kullanılmaz.
- Dosyalar bilgisayarın içinden sunulur, dış bağlantı yoktur. `latin`, `latin-ext` (Türkmence
  `ň ý ž ä ş ç ö ü`) ve `cyrillic` alt kümeleri yüklenir.
- **Yedek:** gövde `system-ui, "Segoe UI", Roboto, sans-serif`; başlık `Georgia, "Times New Roman", serif`.
- **Rakamlar:** saat ve sayaçlarda `font-variant-numeric: tabular-nums`.
- **Test ekranı:** `/yazi-testi`. Türkmen alfabesinin tamamı, Rus alfabesinin tamamı ve Türkçe özel harfler
  her ağırlıkta görüntülenir.

### Ölçek (rem, kök 16px)

| Rol | Boyut | Satır yüksekliği | Ağırlık | Not |
|---|---|---|---|---|
| `display` | 3rem (48) | 1.1 | 700 | Onay ekranındaki kod |
| `title-lg` | 2rem (32) | 1.15 | 600 | Sayfa başlığı, **EB Garamond** (serif x-yüksekliği küçük olduğu için 4 px büyük) |
| `title` | 1.375rem (22) | 1.25 | 650 | Bölüm başlığı |
| `title-sm` | 1.125rem (18) | 1.3 | 600 | Kart başlığı |
| `body` | 1rem (16) | 1.5 | 400 | Gövde, form alanı (iOS yakınlaştırmasın diye 16) |
| `body-sm` | 0.875rem (14) | 1.45 | 400 | Tablo, ikincil |
| `caption` | 0.8125rem (13) | 1.4 | 500 | Etiket, yardım metni |
| `overline` | 0.75rem (12) | 1.3 | 600 | Büyük harf etiket, `letter-spacing: 0.05em` |


24px ve üstü başlıklarda `letter-spacing: -0.015em`. Başlıklarda `text-wrap: balance`, paragraflarda
`text-wrap: pretty`. Metin kutusu en fazla 65 karakter genişlikte.

## Boşluk

4px tabanlı ölçek: `--space-1` 4, `--space-2` 8, `--space-3` 12, `--space-4` 16, `--space-5` 20,
`--space-6` 24, `--space-8` 32, `--space-10` 40, `--space-12` 48, `--space-16` 64.

- Grup içi boşluk grup arası boşluğun en fazla yarısı.
- Telefonda yan kenar boşluğu 16px, tablette 24px, masaüstünde içerik en fazla 560px (müşteri) ya da
  1280px (panel) genişlikte ortalanır.
- Yan yana çerçeveli kontroller arası en az 12px.

## Köşeler

`--radius-sm` 6px (çip, etiket), `--radius-md` 10px (buton, form alanı), `--radius-lg` 14px (kart),
`--radius-xl` 20px (büyük kod kutusu). İç içe yüzeylerde dış köşe = iç köşe + iç boşluk.

## Gölgeler

Gölge yalnızca yükseltilmiş yüzeylerde (kart, açılır menü, iletişim kutusu) kullanılır. Kenarlık yapı için,
gölge yükseklik için.

```
--shadow-card:  0 0 0 1px rgb(15 31 61 / 0.06), 0 1px 2px rgb(15 31 61 / 0.06), 0 2px 8px rgb(15 31 61 / 0.04)
--shadow-raised: 0 0 0 1px rgb(15 31 61 / 0.08), 0 4px 12px rgb(15 31 61 / 0.10), 0 12px 32px rgb(15 31 61 / 0.08)
```

Gölgeli yüzeylerde `border: 1px solid transparent` bulunur (Windows yüksek kontrast modu için).

## Hareket

- Süreler: `--duration-fast` 120ms (renk, hover), `--duration-base` 200ms (içerik değişimi), `--duration-slow`
  320ms (iletişim kutusu açılışı).
- Yumuşatma: `--ease-out: cubic-bezier(0.2, 0.8, 0.2, 1)`.
- Yalnızca `opacity` ve `transform` canlandırılır.
- `prefers-reduced-motion: reduce` altında bütün geçişler 0ms'ye iner; tam ekran uyarı sadece görünür,
  hareket etmez.

## Bileşenler

| Bileşen | Kurallar |
|---|---|
| Buton | Yükseklik 48px, küçük buton 44px (her yerde dokunma alanı ≥ 44×44). Hover yalnız fare olan cihazlarda; dokunmatikte `:active` rengiyle basılı geri bildirimi, yerleşim kaymaz. `primary` dolu lacivert, `secondary` beyaz zemin + kenarlık, `ghost` sadece metin, `danger` kenarlıklı kırmızı metin. Yükleniyor durumunda metin yerinde kalır, yanında döner gösterge, buton devre dışı. |
| Form alanı | 48px yükseklik, 16px yazı, `--color-border-strong` kenarlık, odakta 2px lacivert halka + 2px boşluk. Etiket alanın üstünde, hata metni altında kırmızı, `aria-describedby` ile bağlı. |
| Seçim kartı (hizmet) | Tüm kart tıklanabilir `<button>`. Hizmet adı + süre. Seçili: lacivert kenarlık + onay ikonu. |
| Saat çipi | 30 dakikalık saatler (09:00 … 18:30), ızgara, en az 76px genişlik, 48px yükseklik. Yalnız üç durum: boş, **dolu**, **geçti**. Kalan yer sayısı gösterilmez. Kapalı saatler soluk ve `disabled`; ekran okuyucuya "dolu" ya da "geçti" söylenir. Canlı güncellemede klavye odağı aynı saatte kalır. |
| Canlı uyarı | Seçilen saat başkası tarafından alınınca saat listesinin üstünde sarı uyarı bandı (`role="alert"`) ve seçim kalkar. |
| Panel saat grubu | "10:00 · 2/2 · dolu" (kırmızı) ya da "1/2 · boş yer var" (yeşil) başlığı altında o saatin randevuları. Yeni gelen randevu 4 sn altın çerçeveyle vurgulanır (hareketi azaltta yalnız çerçeve). |
| Durum etiketi | Küçük harfli metin + 8px nokta. Renk + yazı birlikte. |
| Uyarı bandı | Sayfa başında tam genişlik, ikon + metin + varsa eylem. `role="alert"` sadece hatalarda. |
| Kod kutusu | Lacivert zemin, altın kod, `display` ya da daha büyük; kod harf-harf okunabilir (`aria-label="A tire 12"`). |
| Boş / yükleniyor / hata | Her liste için üçü de tanımlıdır. Yükleniyor: iskelet satırlar (hareketi azaltta düz). Boş: kısa açıklama + bir sonraki adım. Hata: ne oldu + "Tekrar dene". |

## Logo

Geçici yazı-logo: lacivert zemin üstünde ince altın çizgi ve ofis adı (EB Garamond 600, harf aralığı
0.01em). Ayarlardan ofis adı değişince logo da değişir. Gerçek logo dosyası gelince başlıklara eklenecek
(`.wordmark__img` stili hazır).
