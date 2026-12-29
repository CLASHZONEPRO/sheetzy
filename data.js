/* Sheetzy data: templates + samples */
/* Sheetzy ready sample sheets (apna data, apna code) */
window.SAMPLES = {
  kharche: {
    name: 'Kharche ka hisaab',
    rows: 40, cols: 6,
    widths: { 1: 130, 2: 110, 3: 90, 4: 110, 5: 120, 6: 150 },
    cells: [
      ['Din', 'Kaam', 'Kharcha (₹)', 'Kisne diya', 'Note', ''],
      ['1 December', 'Sabzi aur doodh', 240, 'Mummy', 'Subah bazaar', ''],
      ['2 December', 'Auto - school', 60, 'Main', '', ''],
      ['3 December', 'Mobile recharge', 239, 'Main', 'Jio 1.5GB/din', ''],
      ['4 December', 'Dawai', 180, 'Papa', 'Bukhar ki', ''],
      ['5 December', 'Copy-pen', 95, 'Main', '', ''],
      ['6 December', 'Chai-nashta', 120, 'Mummy', 'Mehman aaye', ''],
      ['7 December', 'Bijli bill', 640, 'Papa', '', ''],
      ['', '', '', '', '', ''],
      ['', 'KUL KHARCHA', '=SUM(C2:C8)', '', '', ''],
      ['', 'Sabse bada kharcha', '=MAX(C2:C8)', '', '', ''],
      ['', 'Roz ka ausat', '=ROUND(AVERAGE(C2:C8),0)', '', '', ''],
      ['', 'Kitni entry', '=COUNT(C2:C8)', '', '', ''],
      ['', 'Sabse kam', '=MIN(C2:C8)', '', '', '']
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 5 }, style: { b: true, bg: '#ccfbf1', al: 'center' } },
      { r: 10, c: 2, to: { r: 14, c: 3 }, style: { b: true } },
      { r: 10, c: 3, to: { r: 14, c: 3 }, style: { fmt: 'currency', b: true } },
      { r: 2, c: 3, to: { r: 8, c: 3 }, style: { fmt: 'currency' } }
    ],
    note: 'Kharche likho, total apne aap aa jayega. Naya kharcha jodne ke liye row 9 mein likho aur SUM ki range badal do - ya "Neeche bharo" dabao.'
  },
  marks: {
    name: 'Marks sheet',
    rows: 40, cols: 7,
    widths: { 1: 140, 2: 80, 3: 80, 4: 80, 5: 80, 6: 90, 7: 110 },
    cells: [
      ['Naam', 'Hindi', 'English', 'Maths', 'Science', 'Total', 'Percentage'],
      ['Gopal', 78, 65, 88, 72, '=SUM(B2:E2)', '=ROUND(F2/400*100,1)'],
      ['Sita', 85, 91, 76, 80, '=SUM(B3:E3)', '=ROUND(F3/400*100,1)'],
      ['Ramesh', 55, 48, 62, 51, '=SUM(B4:E4)', '=ROUND(F4/400*100,1)'],
      ['Kavita', 92, 88, 95, 90, '=SUM(B5:E5)', '=ROUND(F5/400*100,1)'],
      ['', '', '', '', '', '', ''],
      ['Sabse zyada', '=MAX(B2:B5)', '=MAX(C2:C5)', '=MAX(D2:D5)', '=MAX(E2:E5)', '', ''],
      ['Sabse kam', '=MIN(B2:B5)', '=MIN(C2:C5)', '=MIN(D2:D5)', '=MIN(E2:E5)', '', ''],
      ['Class ausat', '=ROUND(AVERAGE(B2:B5),1)', '=ROUND(AVERAGE(C2:C5),1)', '=ROUND(AVERAGE(D2:D5),1)', '=ROUND(AVERAGE(E2:E5),1)', '', ''],
      ['Pass kitne', '=COUNTIF(B2:B5,">=33")', '=COUNTIF(C2:C5,">=33")', '=COUNTIF(D2:D5,">=33")', '=COUNTIF(E2:E5,">=33")', '', '']
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 7 }, style: { b: true, bg: '#ccfbf1', al: 'center' } },
      { r: 2, c: 6, to: { r: 5, c: 6 }, style: { b: true } },
      { r: 2, c: 7, to: { r: 5, c: 7 }, style: { fmt: 'decimal', b: true, fc: '#0f766e' } },
      { r: 7, c: 1, to: { r: 10, c: 1 }, style: { b: true } }
    ],
    note: 'Marks bharo - Total aur Percentage khud nikal aayega. Percentage ko "Pratishat" format bhi de sakte hain.'
  },
  kaam: {
    name: 'Kaam ki list',
    rows: 30, cols: 5,
    widths: { 1: 60, 2: 240, 3: 110, 4: 130, 5: 110 },
    cells: [
      ['No.', 'Kaam', 'Kab tak', 'Kisko', 'Ho gaya?'],
      [1, 'Bijli ka bill bharna', '5 December', 'Papa', 'Haan'],
      [2, 'Maths ki copy kharidni', '6 December', 'Main', 'Haan'],
      [3, 'School form jama karna', '8 December', 'Main', 'Nahi'],
      [4, 'Doodh wale ko paise', '10 December', 'Mummy', 'Nahi'],
      [5, 'Khelo Rajasthan form', '12 December', 'Main', 'Nahi'],
      ['', '', '', '', ''],
      ['', 'Kul kaam', '=COUNTA(B2:B6)', '', ''],
      ['', 'Ho gaye', '=COUNTIF(E2:E6,"Haan")', '', ''],
      ['', 'Bache hain', '=COUNTIF(E2:E6,"Nahi")', '', '']
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 5 }, style: { b: true, bg: '#ccfbf1', al: 'center' } },
      { r: 8, c: 2, to: { r: 10, c: 3 }, style: { b: true } }
    ],
    note: '"Ho gaya?" column mein Haan ya Nahi likho - neeche ginti khud badal jayegi.'
  }
};
