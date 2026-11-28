'use strict';
(function () {
  function properties(label) {
    return String(label || '').split(' / ').flatMap(part => {
      const match = part.match(/^([^:：]+)[:：]\s*(.+)$/);
      return match ? [{ name: match[1].trim(), value: match[2].trim() }] : [];
    });
  }

  function packCount(attributes) {
    for (const { name, value } of attributes) {
      const packProperty = /^(?:pack size|pack count|items per pack|pieces per pack|package quantity|quantity per pack|packaging quantity|包装数量|每包数量|每盒数量|每套件数|багцын (?:тоо|ширхэг))$/iu.test(name.trim());
      const text = value.trim();
      const match = packProperty
        ? text.match(/^(\d{1,4})(?:\s*(?:pcs\.?|pieces?|ш(?:ирхэг)?|件|个|只|片))?(?:\s*(?:\/\s*(?:pack|box|包|盒|套)))?$/iu)
        : text.match(/^pack of (\d{1,4})$/iu) || text.match(/^(\d{1,4})\s*(?:pcs\.?|pieces?|件|个|只|片)\s*\/\s*(?:pack|set|包|盒|套)$/iu);
      if (match && Number(match[1]) > 0) return Number(match[1]);
    }
    return null;
  }

  function guide(product) {
    if (!product) return [];
    const options = (product.variants || []).flatMap(variant => properties(variant.label).concat(properties(variant.original_label)));
    const context = [product.name, product.original_name, ...(product.category_path || [])].join(' ');
    if (options.some(a => /shoe size|foot length|鞋码|脚长|гутлын размер/iu.test(a.name)) ||
      /\b(?:shoes?|boots?|sneakers?|sandals?|slippers?|loafers?|footwear)\b|鞋|靴|гутал|шаахай/iu.test(context)) {
      return ['Цаасан дээр бүтэн гишгээд өсгийн араас хамгийн урт хуруу хүртэл хэмжинэ.',
        'Хоёр хөлөө хэмжиж, их утгыг нийлүүлэгчийн хүснэгттэй см-ээр тулгаарай.'];
    }
    if (/\b(?:clothing|apparel|dress(?:es)?|pants|trousers|jeans|shirts?|sweaters?|jackets?|coats?|hoodies?|skirts?|shorts?|blouses?|tops?|suits?)\b|连衣裙|上衣|裤|衬衫|外套|毛衣|хувцас|даашинз|цамц|өмд|банзал|хүрэм/iu.test(context)) {
      return ['Зөөлөн метрээр цээжний хамгийн өргөн хэсэг, бэлхүүс, ташааны тойргоо хэмжинэ.',
        'Метрээ чангалалгүй, хэмжсэн см-ээ нийлүүлэгчийн хүснэгттэй тулгаарай.'];
    }
    return [];
  }

  function facts(product, variant, stale = false) {
    const selected = typeof variant === 'string' ? properties(variant) : properties(variant?.label).concat(properties(variant?.original_label));
    let pieces = packCount(selected);
    if (pieces === null && !product?.variants?.some(v => v && typeof v === 'object' && packCount(properties(v.label).concat(properties(v.original_label))) !== null)) pieces = packCount(product?.attributes || []);
    return {
      pack: pieces !== null && pieces > 1 ? `1 багцад ${pieces} ширхэг` : pieces === 1 ? '1 нэгжид 1 ширхэг' : '',
      stock: !variant || typeof variant === 'string' ? '' : stale || variant.stock == null ? 'Нөөцийг дахин шалгана' : variant.stock === 0 ? 'Нөөц дууссан' : `Үлдэгдэл: ${variant.stock} нэгж`,
    };
  }

  const choice = { facts, guide };
  if (typeof module !== 'undefined' && module.exports) module.exports = choice;
  else window.ProductChoice = choice;
})();
