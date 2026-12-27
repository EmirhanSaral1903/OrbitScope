# OrbitScope

**Türkçe** | [English](README.en.md)

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25551826.svg)](https://doi.org/10.5281/zenodo.25551826)

NASA Kepler ve TESS ışık eğrilerinde ötegezegen geçiş adaylarını araştırmak için geliştirilmiş bir web uygulaması. Işık düşüşlerini inceler, kataloglarla karşılaştırır ve araştırma raporu oluşturur. Bir adayın gezegen olarak doğrulanması bağımsız gözlem gerektirir.

**[Canlı demo ve deney sonuçları](https://emirhansaral1903.github.io/OrbitScope/)** · [Kaynak kod](https://github.com/EmirhanSaral1903/OrbitScope) · [Yayın rehberi](docs/hosting.md)

**English:** OrbitScope is a web application for searching Kepler and TESS light curves for transiting-exoplanet candidates (box least squares with red-noise scaling, multi-sector duo-transit search, pixel and statistical vetting). Methods, validation results and limitations are described in the [technical report](docs/report-en.md).

## Canlı demo

GitHub Pages üzerinde gerçek bir TESS eğrisini faz katlayabilir ve uzun periyot deneyinin sonuçlarını inceleyebilirsiniz. Yeni NASA sorguları ve bilimsel taramalar için aşağıdaki uygulamayı çalıştırın veya operatör sunucusuna erişin.

## Yerel başlangıç

Node.js 22 ve Git kurulu olmalıdır.

```sh
git clone https://github.com/EmirhanSaral1903/OrbitScope.git
cd OrbitScope
npm start
```

[http://127.0.0.1:3000](http://127.0.0.1:3000) adresini açın. `Ctrl+C` sunucuyu durdurur. Node.js tarafında ek paket kurulumu gerekmez. Canlı NASA, MAST ve Gaia sorguları internet ve `curl` gerektirir.

## Bilimsel araçları kurma

Astropy, piksel analizi, FFI ve uzun periyot aramaları için Python ortamını kurun.

**Windows PowerShell**

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-science.txt
```

**macOS / Linux**

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-science.txt
```

Uygulama `.venv` ortamını otomatik bulur. Başka bir Python kullanıyorsanız `ORBITSCOPE_PYTHON` değişkenini ayarlayın. TRICERATOPS için ayrı bir Python 3.10 ortamı önerilir.

```powershell
py -3.10 -m venv .venv-triceratops
.\.venv-triceratops\Scripts\python.exe -m pip install -r requirements-triceratops.txt
```

Linux ve macOS üzerinde ortamı `python3.10 -m venv .venv-triceratops` ile oluşturun ve `.venv-triceratops/bin/python` üzerinden paketleri kurun. Özel yol için `ORBITSCOPE_TRICERATOPS_PYTHON` kullanın.

## Kullanım

1. **TESS gözlemleri** ekranında TIC kimliği ve sektör seçin. Örnek olarak `88863718`, sektör `34` kullanılabilir.
2. **Araştırma araçları** ile geçiş arayın ve grafikleri inceleyin. CSV yüklerken `time,flux` sütunları ve en az 20 geçerli ölçüm kullanın.
3. **Keşif merkezi** içinde NASA kataloglarını, Gaia komşularını ve fiziksel uyumu kontrol edin.
4. **OrbitScope 4.0** ekranında TIC hedeflerini çok sektörlü uzun periyot kampanyasına ekleyin. Eksik sektör ve kontrol uyarılarını inceleyin.
5. Araştırma paketini ZIP olarak indirin. Paket raporu, yöntemleri ve mevcut sonuçları içerir.

| Araç | İşlev |
| --- | --- |
| TESS gözlemleri | TIC ve sektör seçimi, ışık eğrileri |
| Araştırma araçları | Periyot araması, enjeksiyon, piksel incelemesi |
| Keşif merkezi | Katalog ve Gaia eşleştirmesi, takip planı |
| OrbitScope 2.0 | FFI, TRICERATOPS ve otonom tarama |
| OrbitScope 3.0 | TESS doğrulaması ve pilot karşılaştırması |
| OrbitScope 4.0 | 2–300 gün aralığında çok sektörlü arama |
| OrbitScope 4.2 | TLS, MCMC geçiş uydurma, TTV/O−C, ModShift, ExoFOP özeti, efemeris belirsizlikli gözlem planı |
| OrbitScope 4.3–4.8 | Kırmızı gürültü SNR'ı, yıldıza özgü null, çok sinyalli arama, eksik olay vetosu, katlamalı BLS tohumları, aranabilirlik işareti, ön kayıtlı kör tarama ve tamlığı |

## Bilimsel sonuçlar

| Deney | Sonuç |
| --- | --- |
| TESS doğrulaması | 250 hedef, 200 test hedefi; 85 doğru periyot (4.1: 72) |
| İlk uzun periyot deneyi | 2.400 deneme, 973 gözlenebilir, 210 doğru periyot (4.1: 159), 342'sinde gerçek periyot alias listesinde |
| Ek hedef deneyi | 8 yıldız, 720 deneme, 190 gözlenebilir, 23 doğru periyot (4.1: 13), 86'sında gerçek periyot alias listesinde |
| Bilinen 30 uzun periyotlu gezegen | Tüm sektörlerle kör aramada 13/30, üç sinyalden birinde 15/30; 100–300 günde 0/3 |
| Önceden kayıtlı kör tarama | 30 yıldız; aday çıkmadı (ölçütü geçen tek sinyal tutulan çift). Tamlık (aranabilir 24 yıldız): 25 günlük 6 R⊕ için ~%88, 100 gün için ~%62, 2–3 R⊕ için ≤ %20 |
| Yanlış pozitif ayrımı | 500 TOI; 5 katlı CV AUC 0,911 (yıldız, katalog ve Gaia RUWE özellikleriyle; kısmen döngüsel) |
| Null testleri | Yanlış alarm SNR düzeyi yıldıza bağlı; bir yıldızda ters çevrilmiş veride SNR 29–60 |

Bütün ölçümler `node reproduce.js` ile yeniden üretilir ([araştırma belgesi, 4.7–4.8](docs/research.md#orbitscope-48-katlamalı-bls-tohumları-ve-aranabilirlik-işareti)). İki sayfalık İngilizce özet: [docs/summary-en.md](docs/summary-en.md).

4.2 değişiklikleri ve önce/sonra karşılaştırması [araştırma belgesinde](docs/research.md#orbitscope-42-yöntem-düzeltmeleri-ve-yeniden-ölçüm) bulunur.

İlk uzun periyot deneyi iki yıldız içerir. Ek deney önceki örneklerden ayrı, yüksek ekliptik enlemdeki sekiz yıldızı kullanır. Aynı yıldızdaki denemeler ilişkilidir. Sonuçlar tüm TESS yıldızlarına genellenemez ve skorlar gezegen olasılığı değildir.

[Yöntemler ve deney komutları](docs/research.md) · [Ek deney rehberi](docs/validation5.md) · [Ek deney sonuçları](data/validation5/results.json)

## Proje durumu

Proje 4.8 sürümüyle tamamlandı; yeni yöntem geliştirmesi planlanmıyor. Açık kalan sorun, karar eşiklerinin yıldız başına kalibre edilmesi. Bu, aynı 30 yıldız üzerinde ayar yapmakla değil, her yıldız için çok sayıda null üretip farklı yıldızlarda yeni bir ön kayıtlı taramayla çözülebilir. Ayrıntı: [teknik rapor, bölüm 4 ve 6](docs/report-en.md#4-limitations).

## Sunucu ve Docker

Docker imajı Node.js, Python ve bilimsel bağımlılıkları içerir. Genel sunucu modu erişim anahtarı, HTTPS ve işlem sınırları kullanır. Render için `render.yaml` hazırdır. [Yayın ve güvenlik rehberi](docs/hosting.md) kurulum, depolama ve erişim ayrıntılarını açıklar. Tam operatör sunucusunun yayın durumu bu rehberde belirtilir.

## Testler

```sh
npm test
node build-site.js
python -m unittest discover -s tests -p "test_*.py" -v
npm run format:check
```

Python testleri bilimsel ortamı gerektirir: `requirements-science.txt`. Biçim denetimi için önce `npm ci` çalıştırın. Kod Prettier ve Black ile biçimlendirilir; `npm run format` iki aracı birlikte çalıştırır. [GitHub Actions](https://github.com/EmirhanSaral1903/OrbitScope/actions) Node, Python, statik site ve Docker kontrollerini çalıştırır.

## Veri kaynakları

- [NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu/)
- [MAST TESS](https://archive.stsci.edu/missions-and-data/active-missions/tess) ve [TESSCut](https://mast.stsci.edu/tesscut/docs/)
- [Gaia arşivi](https://gea.esac.esa.int/archive/)

Yöntemlerin kaynakları [araştırma belgesinde](docs/research.md#kaynaklar-ve-sınırlar) bulunur.

## Lisans

Kod [MIT lisansı](LICENSE) ile dağıtılır. Atıf bilgisi `CITATION.cff` dosyasındadır. DOI (tüm sürümler): [10.5281/zenodo.25551826](https://doi.org/10.5281/zenodo.25551826); 4.8.0 sürümü: [10.5281/zenodo.25551827](https://doi.org/10.5281/zenodo.25551827). `data/` altındaki katalog ve ışık eğrisi türevleri kendi kaynaklarının (NASA Exoplanet Archive, MAST, Gaia) kullanım koşullarına tabidir.
