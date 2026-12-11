// הגדרות בסיס. את שם התינוק, תאריך הלידה וההורים אפשר לשנות גם מתוך האפליקציה (⚙️).
window.APP_CONFIG = {
  owner: "more-omer",
  repo: "Aviv_Food",
  // הנתונים נשמרים בענף נפרד, כדי שכל עדכון לא יבנה מחדש את האתר.
  // אם הענף לא קיים, האפליקציה יוצרת אותו לבד בשמירה הראשונה.
  dataBranch: "data",
  dataPath: "log.json",
  defaults: {
    name: "אביב",
    birthDate: "",
    parents: ["אמא", "אבא"]
  },
  // כל כמה שניות לבדוק אם יש עדכונים
  refreshSeconds: { editor: 30, viewer: 90 }
};
