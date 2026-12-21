# Ek uzun periyot doğrulaması

[Ana sayfa](../README.md) · [Yöntemler](research.md)

Önceki TESS doğrulaması ve uzun periyot deneyinde kullanılan TIC kimlikleri dışlandı. NASA TOI kataloğundaki CP ve FP kayıtlarından yüksek mutlak ekliptik enleme sahip hedefler seçildi. MAST üzerinden en az iki kullanılabilir SPOC sektörü bulunan sekiz yıldız elde edildi. Bu seçim rastgele bir TESS örneklemi oluşturmaz.

Her hedefte NASA arşivindeki bilinen TOI ephemerisleri maskelendi. Gerçek ışık eğrilerine 30, 60, 100, 200 ve 280 günlük periyotlarda, 300, 1.000 ve 3.000 ppm derinliklerde yapay geçişler eklendi. Her hedef, periyot ve derinlik için altı tohumlu rastgele faz kullanıldı. En az iki gözlenebilir olay gerektiren mevcut kör olay çifti araması çalıştırıldı.

**4.2 sonucu:** 720 denemenin 190'ında iki olay gözlenebilirdi. 20 doğru periyot bulundu. Periyoda göre doğru bulma sayıları sırasıyla 17, 2, 0, 0 ve 1. Gerçek periyot 76 denemede, raporlanan alias listesindeydi (sırasıyla 53, 13, 8, 1 ve 1).

**4.1 sonucu:** 189 gözlenebilir denemede 13 doğru periyot vardı. Periyoda göre sayılar 11, 1, 0, 0 ve 1 idi. Eski ayarlar `--detrend-window 0 --white-noise --stride --tag old` ile aynı sonucu verir. Farkın nedenleri [araştırma belgesinde](research.md#orbitscope-42-yöntem-düzeltmeleri-ve-yeniden-ölçüm) açıklanır.

 Sonuçlar yeni gezegen keşfi anlamına gelmez. Aynı yıldız üzerindeki denemeler ilişkilidir. Rapordaki Wilson aralıkları yalnızca betimleyicidir ve yıldızlar arası belirsizliği kapsamaz.

[Sabit hedefler ve kaynaklar](../data/validation5/hosts.json) · [Toplam, hedef ve hücre sonuçları](../data/validation5/results.json)

## Tekrar çalıştırma

Node.js 22 ve bilimsel Python ortamı gerekir. Depodaki sabit hedefleri kullanarak eğrileri indirin.

```sh
node fetch-validation5.js
python validation5.py --workers 6
python null-test.py --shifts 20
```

Windows'ta ikinci komut için `.venv\Scripts\python.exe` kullanabilirsiniz. Deney tasarımı ve tamamlanan denemeler `.cache/validation5/` altında saklanır. Kesilen çalıştırma aynı tasarımla devam eder. Yeni hedef seçimi için `prepare-validation5.js`, ardından `pin-validation5-ephemerides.js` çalıştırılır. Farklı tasarımda eski önbelleği önce yedekleyin.
