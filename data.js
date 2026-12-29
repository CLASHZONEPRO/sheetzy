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
  },

  /* ---- 28 naye templates (v1.13.0) ---- */
  gharBudget: {
    name: "Ghar ka budget",
    rows: 60, cols: 19,
    widths: { 1: 130, 2: 150, 3: 150, 4: 130 },
    cells: [
      ["Kaam", "Mahine ka plan (₹)", "Ab tak kharch (₹)", "Bacha (₹)"],
      ["Kirana", 8000, 5200, "=B2-C2"],
      ["Doodh", 2400, 1600, "=B3-C3"],
      ["Bijli-pani", 3000, 2100, "=B4-C4"],
      ["School fees", 5000, 5000, "=B5-C5"],
      ["Auto-petrol", 2500, 1800, "=B6-C6"],
      ["Dawai", 1500, 600, "=B7-C7"],
      ["", "", "", ""],
      ["KUL", "=SUM(B2:B7)", "=SUM(C2:C7)", "=SUM(D2:D7)"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 18 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 2, to: { r: 9, c: 2 }, style: { fmt: "currency" } },
      { r: 2, c: 3, to: { r: 9, c: 3 }, style: { fmt: "currency" } },
      { r: 2, c: 4, to: { r: 9, c: 4 }, style: { fmt: "currency" } }
    ],
    note: "Plan aur kharch likho - \"Bacha\" apne aap nikal aayega."
  },
  emiCalc: {
    name: "EMI calculator",
    rows: 60, cols: 8,
    widths: { 1: 200, 2: 170 },
    cells: [
      ["Vivaran", "Value"],
      ["Udhaar (₹)", 100000],
      ["Saalana byaj (%)", 11],
      ["Mahine", 24],
      ["", ""],
      ["EMI (har mahina)", "=PMT(B3/12/100,B4,-B2)"],
      ["Kul chukaya", "=B6*B4"],
      ["Kul byaj", "=B7-B2"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 7 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 2, to: { r: 8, c: 2 }, style: { fmt: "currency" } }
    ],
    note: "Sirf 3 value badlo - EMI, kul byaj sab apne aap."
  },
  udhaarKhata: {
    name: "Udhaar khata",
    rows: 60, cols: 15,
    widths: { 1: 130, 2: 110, 3: 110, 4: 120, 5: 110 },
    cells: [
      ["Naam", "Kitna (₹)", "Tareekh", "Wapas mila (₹)", "Bacha (₹)"],
      ["Ramesh", 5000, "05/12/2026", 2000, "=B2-D2"],
      ["Sita", 2500, "07/12/2026", 0, "=B3-D3"],
      ["Mohan", 1200, "10/12/2026", 1200, "=B4-D4"],
      ["Kavita", 3000, "12/12/2026", 1000, "=B5-D5"],
      ["", "", "", "", ""],
      ["KUL", "=SUM(B2:B5)", "", "=SUM(D2:D5)", "=SUM(E2:E5)"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 14 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 2, to: { r: 7, c: 2 }, style: { fmt: "currency" } },
      { r: 2, c: 4, to: { r: 7, c: 4 }, style: { fmt: "currency" } },
      { r: 2, c: 5, to: { r: 7, c: 5 }, style: { fmt: "currency" } }
    ],
    note: "Udhaar diya aur wapas mila likho - kitna baaki hai saaf dikhega."
  },
  gstInvoice: {
    name: "GST invoice",
    rows: 60, cols: 11,
    widths: { 1: 170, 2: 70, 3: 110, 4: 130 },
    cells: [
      ["Saaman", "Nag", "Rate (₹)", "Amount (₹)"],
      ["Sabun", 10, 45, "=B2*C2"],
      ["Tel", 5, 160, "=B3*C3"],
      ["Chawal (kg)", 8, 55, "=B4*C4"],
      ["", "", "", ""],
      ["", "", "Total", "=SUM(D2:D4)"],
      ["", "", "GST 18%", "=ROUND(D5*0.18,2)"],
      ["", "", "Kul bill", "=D5+D6"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 10 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 3, to: { r: 8, c: 3 }, style: { fmt: "currency" } },
      { r: 2, c: 4, to: { r: 8, c: 4 }, style: { fmt: "currency" } }
    ],
    note: "GST rate cell D6 me 0.18 hai - apne rate se badal lo (5%, 12%, 18%)."
  },
  dukaanBill: {
    name: "Dukaan ka bill",
    rows: 60, cols: 10,
    widths: { 1: 90, 2: 120, 3: 180, 4: 120, 5: 90 },
    cells: [
      ["Din", "Grahak", "Saaman", "Rakam (₹)", "Paid?"],
      ["15/12", "Suresh", "2 kg aata, tel", 380, "Haan"],
      ["15/12", "Meena", "Sabun, shampoo", 240, "Haan"],
      ["16/12", "Rafiq", "Chawal 5 kg", 275, "Nahi"],
      ["16/12", "Sunita", "Biscuit, chai", 120, "Haan"],
      ["", "", "", "", ""],
      ["", "", "Kul", "=SUM(D2:D5)", ""]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 9 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 4, to: { r: 7, c: 4 }, style: { fmt: "currency" } }
    ],
    note: "Roz ka bill likho - kul apne aap."
  },
  stockRegister: {
    name: "Stock register",
    rows: 60, cols: 13,
    widths: { 1: 150, 2: 120, 3: 90, 4: 90, 5: 100 },
    cells: [
      ["Saaman", "Khulta stock", "Aaya", "Gaya", "Bacha"],
      ["Sabun", 40, 100, 85, "=B2+C2-D2"],
      ["Tel (ltr)", 12, 30, 22, "=B3+C3-D3"],
      ["Chawal (kg)", 50, 120, 95, "=B4+C4-D4"],
      ["Chini (kg)", 25, 60, 40, "=B5+C5-D5"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 12 }, style: { b: true, bg: "#ccfbf1", al: "center" } }
    ],
    note: "Aaya-gaya likho, bacha stock khud nikal aayega."
  },
  saleRegister: {
    name: "Sale register",
    rows: 60, cols: 10,
    widths: { 1: 100, 2: 90, 3: 120, 4: 120, 5: 110, 6: 120 },
    cells: [
      ["Tareekh", "Bill no.", "Grahak", "Rakam (₹)", "GST (₹)", "Kul (₹)"],
      ["15/12", "101", "Suresh", 380, "=ROUND(D2*0.18,2)", "=D2+E2"],
      ["15/12", "102", "Meena", 240, "=ROUND(D3*0.18,2)", "=D3+E3"],
      ["16/12", "103", "Rafiq", 275, "=ROUND(D4*0.18,2)", "=D4+E4"],
      ["", "", "", "", "", ""],
      ["", "", "Kul", "=SUM(D2:D4)", "=SUM(E2:E4)", "=SUM(F2:F4)"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 9 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 4, to: { r: 6, c: 4 }, style: { fmt: "currency" } },
      { r: 2, c: 5, to: { r: 6, c: 5 }, style: { fmt: "currency" } },
      { r: 2, c: 6, to: { r: 6, c: 6 }, style: { fmt: "currency" } }
    ],
    note: "Har bikri likho - GST aur kul apne aap."
  },
  purchaseOrder: {
    name: "Purchase order",
    rows: 60, cols: 11,
    widths: { 1: 160, 2: 70, 3: 110, 4: 130 },
    cells: [
      ["Saaman", "Nag", "Rate (₹)", "Amount (₹)"],
      ["Aata (kg)", 50, 32, "=B2*C2"],
      ["Tel (ltr)", 20, 140, "=B3*C3"],
      ["Chawal (kg)", 40, 52, "=B4*C4"],
      ["", "", "Kul", "=SUM(D2:D4)"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 10 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 3, to: { r: 5, c: 3 }, style: { fmt: "currency" } },
      { r: 2, c: 4, to: { r: 5, c: 4 }, style: { fmt: "currency" } }
    ],
    note: "Supplier ko bhejne ke liye - nag aur rate bharo."
  },
  quotation: {
    name: "Quotation",
    rows: 60, cols: 10,
    widths: { 1: 170, 2: 70, 3: 110, 4: 130 },
    cells: [
      ["Kaam", "Nag", "Rate (₹)", "Rakam (₹)"],
      ["Painting (sq ft)", 800, 18, "=B2*C2"],
      ["Putty (sq ft)", 800, 12, "=B3*C3"],
      ["Colour (bucket)", 4, 2400, "=B4*C4"],
      ["", "", "Kul", "=SUM(D2:D4)"],
      ["", "", "GST 18%", "=ROUND(D5*0.18,2)"],
      ["", "", "Kul quote", "=D5+D6"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 9 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 3, to: { r: 7, c: 3 }, style: { fmt: "currency" } },
      { r: 2, c: 4, to: { r: 7, c: 4 }, style: { fmt: "currency" } }
    ],
    note: "Grahak ko rate bhejne ke liye ready quotation."
  },
  salarySheet: {
    name: "Salary sheet",
    rows: 60, cols: 12,
    widths: { 1: 120, 2: 100, 3: 100, 4: 110, 5: 110, 6: 110 },
    cells: [
      ["Naam", "Din kaam", "Roz (₹)", "Kul (₹)", "Advance (₹)", "Dena (₹)"],
      ["Ramesh", 26, 600, "=B2*C2", 2000, "=D2-E2"],
      ["Sita", 24, 550, "=B3*C3", 0, "=D3-E3"],
      ["Mohan", 26, 500, "=B4*C4", 1000, "=D4-E4"],
      ["Kavita", 22, 650, "=B5*C5", 500, "=D5-E5"],
      ["", "", "", "", "", ""],
      ["KUL", "", "", "=SUM(D2:D5)", "=SUM(E2:E5)", "=SUM(F2:F5)"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 11 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 3, to: { r: 7, c: 3 }, style: { fmt: "currency" } },
      { r: 2, c: 4, to: { r: 7, c: 4 }, style: { fmt: "currency" } },
      { r: 2, c: 5, to: { r: 7, c: 5 }, style: { fmt: "currency" } },
      { r: 2, c: 6, to: { r: 7, c: 6 }, style: { fmt: "currency" } }
    ],
    note: "Din aur roz ka rate bharo - salary khud ban jayegi."
  },
  hazriRegister: {
    name: "Hazri register",
    rows: 60, cols: 6,
    widths: { 1: 120, 2: 50, 3: 50, 4: 50, 5: 50, 6: 50, 7: 90 },
    cells: [
      ["Naam", "1", "2", "3", "4", "5", "Hazir"],
      ["Ramesh", "P", "P", "A", "P", "P", "=COUNTIF(B2:F2,\"P\")"],
      ["Sita", "P", "A", "P", "P", "P", "=COUNTIF(B3:F3,\"P\")"],
      ["Mohan", "P", "P", "P", "A", "P", "=COUNTIF(B4:F4,\"P\")"],
      ["Kavita", "A", "P", "P", "P", "P", "=COUNTIF(B5:F5,\"P\")"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 5 }, style: { b: true, bg: "#ccfbf1", al: "center" } }
    ],
    note: "P = aaya, A = chhutti. Kitne din aaya wo khud gin lega."
  },
  feeReceipt: {
    name: "Fee receipt",
    rows: 60, cols: 8,
    widths: { 1: 100, 2: 130, 3: 80, 4: 110, 5: 100 },
    cells: [
      ["Tareekh", "Naam", "Class", "Fee (₹)", "Mode"],
      ["01/12", "Gopal", "10", 1500, "Cash"],
      ["01/12", "Sita", "9", 1400, "UPI"],
      ["02/12", "Ramesh", "8", 1200, "Cash"],
      ["02/12", "Kavita", "10", 1500, "UPI"],
      ["", "", "", "", ""],
      ["", "", "Kul", "=SUM(D2:D5)", ""]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 7 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 4, to: { r: 7, c: 4 }, style: { fmt: "currency" } }
    ],
    note: "Fee milne par entry karo - din ka total apne aap."
  },
  schoolMarksheet: {
    name: "School marksheet",
    rows: 60, cols: 8,
    widths: { 1: 130, 2: 80, 3: 90, 4: 80, 5: 90, 6: 90, 7: 80 },
    cells: [
      ["Naam", "Hindi", "English", "Maths", "Science", "Total", "%"],
      ["Gopal", 78, 65, 88, 72, "=SUM(B2:E2)", "=ROUND(F2/400*100,1)"],
      ["Sita", 85, 91, 76, 80, "=SUM(B3:E3)", "=ROUND(F3/400*100,1)"],
      ["Ramesh", 55, 48, 62, 51, "=SUM(B4:E4)", "=ROUND(F4/400*100,1)"],
      ["Kavita", 92, 88, 95, 90, "=SUM(B5:E5)", "=ROUND(F5/400*100,1)"],
      ["", "", "", "", "", "Ausat", "=ROUND(AVERAGE(G2:G5),1)"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 7 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 7, to: { r: 6, c: 7 }, style: { fmt: "decimal" } }
    ],
    note: "Marks bharo - total, percentage aur class average apne aap."
  },
  timetable: {
    name: "Timetable",
    rows: 60, cols: 7,
    widths: { 1: 90, 2: 110, 3: 110, 4: 110, 5: 110, 6: 110 },
    cells: [
      ["Period", "Somvar", "Mangal", "Budh", "Guru", "Shukra"],
      ["1", "Hindi", "English", "Maths", "Science", "Computer"],
      ["2", "English", "Maths", "Hindi", "Maths", "Science"],
      ["3", "Maths", "Science", "English", "Hindi", "English"],
      ["4", "Break", "Break", "Break", "Break", "Break"],
      ["5", "Science", "Computer", "Maths", "English", "Hindi"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 6 }, style: { b: true, bg: "#ccfbf1", al: "center" } }
    ],
    note: "Period aur subject badal lo - school ka timetable ready."
  },
  examResult: {
    name: "Exam result",
    rows: 60, cols: 10,
    widths: { 1: 70, 2: 130, 3: 110, 4: 80, 5: 80, 6: 100 },
    cells: [
      ["Roll", "Naam", "Kul marks", "Max", "%", "Result"],
      ["1", "Gopal", 303, 400, "=ROUND(C2/D2*100,1)", "=IF(E2>=33,\"Pass\",\"Fail\")"],
      ["2", "Sita", 332, 400, "=ROUND(C3/D3*100,1)", "=IF(E3>=33,\"Pass\",\"Fail\")"],
      ["3", "Ramesh", 216, 400, "=ROUND(C4/D4*100,1)", "=IF(E4>=33,\"Pass\",\"Fail\")"],
      ["4", "Kavita", 365, 400, "=ROUND(C5/D5*100,1)", "=IF(E5>=33,\"Pass\",\"Fail\")"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 9 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 5, to: { r: 5, c: 5 }, style: { fmt: "decimal" } }
    ],
    note: "Marks bharo - Pass/Fail aur percentage apne aap."
  },
  libraryRegister: {
    name: "Library register",
    rows: 60, cols: 10,
    widths: { 1: 200, 2: 130, 3: 100, 4: 100 },
    cells: [
      ["Kitaab", "Lene wala", "Din", "Wapas?"],
      ["Gunahon ka Devta", "Ramesh", "15/12", "Nahi"],
      ["Godan", "Sita", "12/12", "Haan"],
      ["Raag Darbari", "Mohan", "10/12", "Haan"],
      ["Maila Aanchal", "Kavita", "16/12", "Nahi"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 9 }, style: { b: true, bg: "#ccfbf1", al: "center" } }
    ],
    note: "Kaun si kitaab kiske paas hai - ek jagah."
  },
  hostelRegister: {
    name: "Hostel register",
    rows: 60, cols: 11,
    widths: { 1: 80, 2: 130, 3: 130, 4: 120, 5: 110 },
    cells: [
      ["Kamra", "Naam", "Mobile", "Kiraya (₹)", "Mil gaya?"],
      ["101", "Ramesh", "98765 43210", 3500, "Haan"],
      ["102", "Sita", "98765 12345", 3500, "Nahi"],
      ["103", "Mohan", "99887 66554", 4000, "Haan"],
      ["104", "Kavita", "90987 65432", 3500, "Haan"],
      ["", "", "", "", ""],
      ["", "", "Kul", "=SUM(D2:D5)", ""]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 10 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 4, to: { r: 7, c: 4 }, style: { fmt: "currency" } }
    ],
    note: "Kamra, kiraya aur payment - sab ek sheet me."
  },
  patientRegister: {
    name: "Patient register",
    rows: 60, cols: 8,
    widths: { 1: 100, 2: 130, 3: 70, 4: 130, 5: 130 },
    cells: [
      ["Tareekh", "Naam", "Umar", "Bimari", "Doctor"],
      ["15/12", "Ramesh", 45, "Bukhar", "Dr. Mehta"],
      ["15/12", "Sita", 32, "Sar dard", "Dr. Khan"],
      ["16/12", "Mohan", 58, "Khaansi", "Dr. Mehta"],
      ["16/12", "Kavita", 27, "Pet dard", "Dr. Rao"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 7 }, style: { b: true, bg: "#ccfbf1", al: "center" } }
    ],
    note: "Clinic ya hospital ka roz ka register."
  },
  opdRegister: {
    name: "OPD register",
    rows: 60, cols: 8,
    widths: { 1: 80, 2: 130, 3: 70, 4: 140, 5: 100 },
    cells: [
      ["Token", "Naam", "Umar", "Problem", "Fee (₹)"],
      ["1", "Ramesh", 45, "Bukhar", 200],
      ["2", "Sita", 32, "Sar dard", 200],
      ["3", "Mohan", 58, "Khaansi", 300],
      ["4", "Kavita", 27, "Pet dard", 200],
      ["", "", "", "Kul", "=SUM(E2:E5)"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 7 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 5, to: { r: 6, c: 5 }, style: { fmt: "currency" } }
    ],
    note: "Token ke saath OPD line - fee ka total bhi."
  },
  hospitalBill: {
    name: "Hospital bill",
    rows: 60, cols: 10,
    widths: { 1: 150, 2: 70, 3: 110, 4: 130 },
    cells: [
      ["Vivaran", "Nag", "Rate (₹)", "Rakam (₹)"],
      ["Doctor fee", 1, 500, "=B2*C2"],
      ["Dawai", 1, 850, "=B3*C3"],
      ["Injection", 2, 120, "=B4*C4"],
      ["Bed (din)", 2, 700, "=B5*C5"],
      ["", "", "Kul", "=SUM(D2:D5)"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 9 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 3, to: { r: 6, c: 3 }, style: { fmt: "currency" } },
      { r: 2, c: 4, to: { r: 6, c: 4 }, style: { fmt: "currency" } }
    ],
    note: "Hospital ka bill - kul apne aap."
  },
  medicineStock: {
    name: "Medicine stock",
    rows: 60, cols: 7,
    widths: { 1: 150, 2: 90, 3: 80, 4: 80, 5: 90, 6: 110 },
    cells: [
      ["Dawai", "Stock", "Aaya", "Gaya", "Bacha", "Expiry"],
      ["Paracetamol", 120, 200, 150, "=B2+C2-D2", "12/2027"],
      ["Crocin", 80, 100, 90, "=B3+C3-D3", "06/2027"],
      ["ORS", 40, 60, 45, "=B4+C4-D4", "03/2028"],
      ["Cetirizine", 60, 0, 55, "=B5+C5-D5", "09/2027"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 6 }, style: { b: true, bg: "#ccfbf1", al: "center" } }
    ],
    note: "Kaun si dawai kitni bachi - aur expiry bhi saath."
  },
  weddingBudget: {
    name: "Wedding budget",
    rows: 60, cols: 11,
    widths: { 1: 170, 2: 130, 3: 130, 4: 120 },
    cells: [
      ["Kaam", "Plan (₹)", "Kharch (₹)", "Bacha (₹)"],
      ["Shaadi ka hall", 80000, 75000, "=B2-C2"],
      ["Khana", 120000, 110000, "=B3-C3"],
      ["Kapde", 60000, 72000, "=B4-C4"],
      ["DJ", 25000, 20000, "=B5-C5"],
      ["Ghodi-baggi", 20000, 18000, "=B6-C6"],
      ["", "", "", ""],
      ["KUL", "=SUM(B2:B6)", "=SUM(C2:C6)", "=SUM(D2:D6)"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 10 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 2, to: { r: 8, c: 2 }, style: { fmt: "currency" } },
      { r: 2, c: 3, to: { r: 8, c: 3 }, style: { fmt: "currency" } },
      { r: 2, c: 4, to: { r: 8, c: 4 }, style: { fmt: "currency" } }
    ],
    note: "Shaadi ka poora hisaab - kahan kitna bacha."
  },
  travelBudget: {
    name: "Travel budget",
    rows: 60, cols: 11,
    widths: { 1: 150, 2: 130, 3: 130, 4: 120 },
    cells: [
      ["Kharcha", "Plan (₹)", "Kharch (₹)", "Bacha (₹)"],
      ["Train/bus", 4000, 3800, "=B2-C2"],
      ["Hotel", 6000, 5500, "=B3-C3"],
      ["Khana", 3000, 2600, "=B4-C4"],
      ["Ghumna", 2500, 3000, "=B5-C5"],
      ["", "", "", ""],
      ["KUL", "=SUM(B2:B5)", "=SUM(C2:C5)", "=SUM(D2:D5)"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 10 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 2, to: { r: 7, c: 2 }, style: { fmt: "currency" } },
      { r: 2, c: 3, to: { r: 7, c: 3 }, style: { fmt: "currency" } },
      { r: 2, c: 4, to: { r: 7, c: 4 }, style: { fmt: "currency" } }
    ],
    note: "Safar ka kharcha - plan se kitna aage-peeche."
  },
  dailyDiary: {
    name: "Daily diary",
    rows: 60, cols: 9,
    widths: { 1: 110, 2: 200, 3: 90, 4: 100 },
    cells: [
      ["Tareekh", "Kaam", "Samay", "Ho gaya?"],
      ["16/12", "Dukaan ka hisaab", "9:00", "Haan"],
      ["16/12", "Bank jana", "11:00", "Nahi"],
      ["16/12", "Mobile recharge", "13:00", "Haan"],
      ["16/12", "Dost se milna", "18:00", "Nahi"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 8 }, style: { b: true, bg: "#ccfbf1", al: "center" } }
    ],
    note: "Din bhar ke kaam - ho gaya par Haan likh do."
  },
  meetingNotes: {
    name: "Meeting notes",
    rows: 60, cols: 12,
    widths: { 1: 150, 2: 120, 3: 220, 4: 100 },
    cells: [
      ["Vishay", "Kaun", "Kya tay hua", "Kab tak"],
      ["Naya order", "Suresh", "50 piece ka order", "20/12"],
      ["Payment", "Meena", "50% advance", "18/12"],
      ["Delivery", "Rafiq", "21/12 tak", "21/12"],
      ["Rate", "Sunita", "2% kam kiya", "31/12"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 11 }, style: { b: true, bg: "#ccfbf1", al: "center" } }
    ],
    note: "Meeting me kya tay hua - likh lo, bhoolna nahi."
  },
  rentReceipt: {
    name: "Rent receipt",
    rows: 60, cols: 11,
    widths: { 1: 110, 2: 120, 3: 110, 4: 110, 5: 90 },
    cells: [
      ["Mahina", "Kiraya (₹)", "Bijli (₹)", "Kul (₹)", "Mila?"],
      ["October", 6000, 850, "=B2+C2", "Haan"],
      ["November", 6000, 920, "=B3+C3", "Haan"],
      ["December", 6000, 780, "=B4+C4", "Nahi"],
      ["", "", "", "", ""],
      ["KUL", "=SUM(B2:B4)", "=SUM(C2:C4)", "=SUM(D2:D4)", ""]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 10 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 2, to: { r: 6, c: 2 }, style: { fmt: "currency" } },
      { r: 2, c: 3, to: { r: 6, c: 3 }, style: { fmt: "currency" } },
      { r: 2, c: 4, to: { r: 6, c: 4 }, style: { fmt: "currency" } }
    ],
    note: "Ghar ka kiraya - kaun se mahine ka mila."
  },
  ledger: {
    name: "Ledger (khata)",
    rows: 60, cols: 12,
    widths: { 1: 100, 2: 180, 3: 110, 4: 110, 5: 120 },
    cells: [
      ["Tareekh", "Vivaran", "Aaya (₹)", "Gaya (₹)", "Balance (₹)"],
      ["01/12", "Opening balance", "", "", 10000],
      ["05/12", "Maal kharida", "", 4500, "=E2-D3"],
      ["08/12", "Bikri", "7000", "", "=E3+C4"],
      ["12/12", "Kiraya", "", 6000, "=E4-D5"],
      ["15/12", "Bikri", "3500", "", "=E5+C6"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 11 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 3, to: { r: 6, c: 3 }, style: { fmt: "currency" } },
      { r: 2, c: 4, to: { r: 6, c: 4 }, style: { fmt: "currency" } },
      { r: 2, c: 5, to: { r: 6, c: 5 }, style: { fmt: "currency" } }
    ],
    note: "Aaya-gaya likho - balance khud chalta rahega."
  },
  balanceSheet: {
    name: "Balance sheet",
    rows: 60, cols: 10,
    widths: { 1: 220, 2: 150 },
    cells: [
      ["Vivaran", "Rakam (₹)"],
      ["NAQAD / BANK", ""],
      ["Bank balance", 45000],
      ["Cash", 8500],
      ["", ""],
      ["KUL SAMPATTI", "=B3+B4"],
      ["", ""],
      ["KARZ", ""],
      ["Dukaan ka udhaar", 20000],
      ["KUL KARZ", "=B9"],
      ["", ""],
      ["NET (sampatti - karz)", "=B5-B10"]
    ],
    styles: [
      { r: 1, c: 1, to: { r: 1, c: 9 }, style: { b: true, bg: "#ccfbf1", al: "center" } },
      { r: 2, c: 2, to: { r: 12, c: 2 }, style: { fmt: "currency" } }
    ],
    note: "Sampatti aur karz likho - net value apne aap."
  }
};
