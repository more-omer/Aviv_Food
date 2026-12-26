// המלצות כמויות לתינוק לפי גיל ומשקל.
// אין API ציבורי אמין לזה, אז החישוב נעשה כאן, לפי הנחיות כלליות מקובלות
// (בערך 150 מ"ל לק"ג ליממה בחודשים הראשונים, עד כ-950 מ"ל ליממה).
// זו הערכה כללית בלבד: ההמלצה של טיפת חלב או רופא/ת הילדים קודמת תמיד.
(function () {
  "use strict";

  const round5 = (n) => Math.max(5, Math.round(n / 5) * 5);

  // כמה האכלות ביממה, לפי גיל בימים: [מינימום, טיפוסי, מקסימום]
  function feedsPerDay(days) {
    if (days < 30) return [8, 8, 12];
    if (days < 61) return [6, 7, 8];
    if (days < 122) return [5, 6, 7];
    if (days < 183) return [5, 5, 6];
    return [3, 4, 5];
  }

  /**
   * @param {number} ageDays גיל בימים
   * @param {number|null} weightKg משקל בק"ג (אם אין, משתמשים בהערכה לפי גיל)
   */
  function recommend(ageDays, weightKg) {
    if (!(ageDays >= 0)) return null;
    const feeds = feedsPerDay(ageDays);
    const notes = [];
    let w = Number(weightKg);
    let weightGuessed = false;
    if (!(w > 0)) {
      // הערכה גסה בלבד, כשאין משקל: 3.3 ק"ג בלידה, עלייה של כ-0.8 ק"ג לחודש בחצי השנה הראשונה
      const months = ageDays / 30.4;
      w = months <= 6 ? 3.3 + months * 0.8 : 8.1 + (months - 6) * 0.35;
      weightGuessed = true;
    }

    let perFeed, daily;
    if (ageDays < 7) {
      // השבוע הראשון: הקיבה קטנה מאוד, הכמות עולה בהדרגה מיום ליום
      const mid = Math.min(70, 10 + ageDays * 10);
      perFeed = [round5(mid * 0.7), round5(mid * 1.3)];
      daily = [perFeed[0] * feeds[0], perFeed[1] * feeds[1]];
      notes.push("בשבוע הראשון הכמות עולה כל יום. זה תקין שהתינוק אוכל מעט.");
    } else if (ageDays < 183) {
      daily = [Math.min(w * 140, 900), Math.min(w * 170, 960)];
      perFeed = [round5(daily[0] / feeds[1]), round5(daily[1] / feeds[1])];
    } else {
      // מחצי שנה: מוצקים נכנסים, החלב נשאר בסיס התזונה
      daily = [600, 900];
      perFeed = [round5(daily[0] / feeds[1]), round5(Math.min(240, daily[1] / feeds[1]))];
      notes.push("מגיל חצי שנה מוסיפים מוצקים, והחלב עדיין חשוב.");
    }

    daily = [round5(daily[0]), round5(daily[1])];
    notes.push("בהנקה: לפי דרישה, בדרך כלל 8–12 פעמים ביממה בחודש הראשון.");
    if (ageDays >= 5) notes.push("סימן טוב שאוכל מספיק: לפחות 6 חיתולים רטובים ביממה.");

    return {
      perFeed,
      daily,
      feeds,
      intervalHours: Math.round((24 / feeds[1]) * 2) / 2,
      weightUsed: Math.round(w * 100) / 100,
      weightGuessed,
      notes
    };
  }

  window.Recommend = { recommend, feedsPerDay };
})();
