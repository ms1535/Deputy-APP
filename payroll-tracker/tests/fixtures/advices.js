'use strict';
// Five 2026 advices, exactly as the reader produces them, with the identification band taken off.
//
// This is the money -- rates, hours, every deduction, the totals. It is not a copy of the PDFs
// and never should be: those carry a home address and a bank routing number. The names and
// numbers that identify a person are gone; what is left is the arithmetic, which is the thing
// under test.
//
// Regenerate by reading real advices through readStubFile() and stripping the same fields.

module.exports = [
  {
    periodEnd: '2026-06-14',
    adviceDate: '2026-06-26',
    adviceNo: '4496904',
    netPay: 2274.49,
    earnings: [
      {
        code: 'REGWAGES',
        rate: 53.78,
        hours: 80,
        current: 4302.4,
        ytd: 48865.2
      }
    ],
    deductions: [
      {
        code: 'MEDICARE TX',
        group: 'Tax',
        current: 57.23
      },
      {
        code: 'FEDTAX',
        group: 'Tax',
        current: 351.59
      },
      {
        code: 'STATE TX',
        group: 'Tax',
        current: 104.24
      },
      {
        code: 'COLUMBUS FUL',
        group: 'Tax',
        current: 98.67
      },
      {
        code: 'BALTMORE ADJ',
        group: 'Tax',
        current: 39.47
      },
      {
        code: 'SDIT2307',
        group: 'Tax',
        current: 34.67
      },
      {
        code: 'HEALT FLXSP',
        group: 'Benefit',
        current: 141.67
      },
      {
        code: 'METLIFE DISA',
        group: 'Benefit',
        current: 49.61
      },
      {
        code: 'BENEFITS FOP',
        group: 'Benefit',
        current: 0
      },
      {
        code: 'HEALTHCARE',
        group: 'Benefit',
        current: 214
      },
      {
        code: 'PERS STNDRD',
        group: 'Benefit',
        current: 430.24
      },
      {
        code: 'VOLLEGAL',
        group: 'Other',
        current: 8.25
      },
      {
        code: 'SUPPL LF',
        group: 'Other',
        current: 0.65
      },
      {
        code: 'OHIO DEF457',
        group: 'Other',
        current: 25
      },
      {
        code: 'WRKCOMPSIP',
        group: 'Other',
        current: 0
      },
      {
        code: 'SUPPORT',
        group: 'Other',
        current: 472.62
      },
      {
        code: '(More',
        group: 'Other',
        current: 0
      }
    ],
    totals: {
      gross: 4302.4,
      grossHours: 80,
      deductions: 2027.91,
      taxable: 3491.49,
      net: 2274.49
    },
    leave: [
      {
        code: 'VACLEAVE',
        beginning: 0,
        earned: 4.6,
        used: 0,
        balance: 181.968,
        ytdEarned: 87.2,
        ytdUsed: 42.25
      },
      {
        code: 'SICKLEAVE',
        beginning: 0,
        earned: 4.6,
        used: 0,
        balance: 304.75,
        ytdEarned: 55.2,
        ytdUsed: 47
      },
      {
        code: 'PRSLLEAVE',
        beginning: 0,
        earned: 0,
        used: 0,
        balance: 32,
        ytdEarned: 0,
        ytdUsed: 8
      },
      {
        code: 'COMPTIME',
        beginning: 0,
        earned: 0,
        used: 0,
        balance: 20.75,
        ytdEarned: 12,
        ytdUsed: 8
      },
      {
        code: 'ADMNEXMPT',
        beginning: 0,
        earned: 0,
        used: 0,
        balance: 0,
        ytdEarned: 0,
        ytdUsed: 0
      }
    ],
    w4: {
      multipleJobs: false,
      dependents: 2000,
      otherIncome: 0,
      deductions: 0,
      federalStatus: 'S',
      federalExtra: 0,
      stateExemptions: 1,
      stateExtra: 0
    },
    warnings: []
  },
  {
    periodEnd: '2026-06-28',
    adviceDate: '2026-07-10',
    adviceNo: '4504190',
    netPay: 2595.29,
    earnings: [
      {
        code: 'REGWAGES',
        rate: 53.78,
        hours: 72,
        current: 3872.16,
        ytd: 52737.36
      },
      {
        code: 'PRSNLPAY',
        rate: 53.78,
        hours: 8,
        current: 430.24,
        ytd: 2515.2
      },
      {
        code: 'HOLWK1.5',
        rate: 81.18,
        hours: 8,
        current: 649.44,
        ytd: 2572.96
      },
      {
        code: 'NONCASH',
        rate: 0,
        hours: 0,
        current: 5,
        ytd: 35
      }
    ],
    deductions: [
      {
        code: 'MEDICARE TX',
        group: 'Tax',
        current: 66.72
      },
      {
        code: 'FEDTAX',
        group: 'Tax',
        current: 481.28
      },
      {
        code: 'STATE TX',
        group: 'Tax',
        current: 129.97
      },
      {
        code: 'COLUMBUS FUL',
        group: 'Tax',
        current: 115.03
      },
      {
        code: 'BALTMORE ADJ',
        group: 'Tax',
        current: 46.01
      },
      {
        code: 'SDIT2307',
        group: 'Tax',
        current: 40.56
      },
      {
        code: 'HEALT FLXSP',
        group: 'Benefit',
        current: 141.67
      },
      {
        code: 'METLIFE DISA',
        group: 'Benefit',
        current: 49.61
      },
      {
        code: 'BENEFITS FOP',
        group: 'Benefit',
        current: 0
      },
      {
        code: 'HEALTHCARE',
        group: 'Benefit',
        current: 214
      },
      {
        code: 'PERS STNDRD',
        group: 'Benefit',
        current: 495.18
      },
      {
        code: 'VOLLEGAL',
        group: 'Other',
        current: 8.25
      },
      {
        code: 'SUPPL LF',
        group: 'Other',
        current: 0.65
      },
      {
        code: 'OHIO DEF457',
        group: 'Other',
        current: 25
      },
      {
        code: 'WRKCOMPSIP',
        group: 'Other',
        current: 0
      },
      {
        code: 'SUPPORT',
        group: 'Other',
        current: 472.62
      },
      {
        code: '(More',
        group: 'Other',
        current: 70
      }
    ],
    totals: {
      gross: 4956.84,
      grossHours: 88,
      deductions: 2356.55,
      taxable: 4080.99,
      net: 2595.29
    },
    leave: [
      {
        code: 'VACLEAVE',
        beginning: 0,
        earned: 4.6,
        used: 0,
        balance: 186.568,
        ytdEarned: 91.8,
        ytdUsed: 42.25
      },
      {
        code: 'SICKLEAVE',
        beginning: 0,
        earned: 4.6,
        used: 0,
        balance: 309.35,
        ytdEarned: 59.8,
        ytdUsed: 47
      },
      {
        code: 'PRSLLEAVE',
        beginning: 0,
        earned: 0,
        used: 8,
        balance: 24,
        ytdEarned: 0,
        ytdUsed: 16
      },
      {
        code: 'COMPTIME',
        beginning: 0,
        earned: 0,
        used: 0,
        balance: 20.75,
        ytdEarned: 12,
        ytdUsed: 8
      },
      {
        code: 'ADMNEXMPT',
        beginning: 0,
        earned: 0,
        used: 0,
        balance: 0,
        ytdEarned: 0,
        ytdUsed: 0
      }
    ],
    w4: {
      multipleJobs: false,
      dependents: 2000,
      otherIncome: 0,
      deductions: 0,
      federalStatus: 'S',
      federalExtra: 0,
      stateExemptions: 1,
      stateExtra: 0
    },
    warnings: []
  },
  {
    periodEnd: '2026-07-12',
    adviceDate: '2026-07-24',
    adviceNo: '4511451',
    netPay: 2666.95,
    earnings: [
      {
        code: 'REGWAGES',
        rate: 53.78,
        hours: 80,
        current: 4302.4,
        ytd: 57039.76
      },
      {
        code: 'HOLWK1.5',
        rate: 81.18,
        hours: 8,
        current: 649.44,
        ytd: 3222.4
      }
    ],
    deductions: [
      {
        code: 'MEDICARE TX',
        group: 'Tax',
        current: 66.64
      },
      {
        code: 'FEDTAX',
        group: 'Tax',
        current: 480.18
      },
      {
        code: 'STATE TX',
        group: 'Tax',
        current: 129.72
      },
      {
        code: 'COLUMBUS FUL',
        group: 'Tax',
        current: 114.9
      },
      {
        code: 'BALTMORE ADJ',
        group: 'Tax',
        current: 45.96
      },
      {
        code: 'SDIT2307',
        group: 'Tax',
        current: 40.51
      },
      {
        code: 'HEALT FLXSP',
        group: 'Benefit',
        current: 141.67
      },
      {
        code: 'METLIFE DISA',
        group: 'Benefit',
        current: 49.61
      },
      {
        code: 'BENEFITS FOP',
        group: 'Benefit',
        current: 0
      },
      {
        code: 'HEALTHCARE',
        group: 'Benefit',
        current: 214
      },
      {
        code: 'PERS STNDRD',
        group: 'Benefit',
        current: 495.18
      },
      {
        code: 'VOLLEGAL',
        group: 'Other',
        current: 8.25
      },
      {
        code: 'SUPPL LF',
        group: 'Other',
        current: 0.65
      },
      {
        code: 'OHIO DEF457',
        group: 'Other',
        current: 25
      },
      {
        code: 'WRKCOMPSIP',
        group: 'Other',
        current: 0
      },
      {
        code: 'SUPPORT',
        group: 'Other',
        current: 472.62
      },
      {
        code: '(More',
        group: 'Other',
        current: 0
      }
    ],
    totals: {
      gross: 4951.84,
      grossHours: 88,
      deductions: 2284.89,
      taxable: 4075.99,
      net: 2666.95
    },
    leave: [
      {
        code: 'VACLEAVE',
        beginning: 0,
        earned: 4.6,
        used: 0,
        balance: 207.168,
        ytdEarned: 112.4,
        ytdUsed: 42.25
      },
      {
        code: 'SICKLEAVE',
        beginning: 0,
        earned: 4.6,
        used: 0,
        balance: 313.95,
        ytdEarned: 64.4,
        ytdUsed: 47
      },
      {
        code: 'PRSLLEAVE',
        beginning: 0,
        earned: 0,
        used: 0,
        balance: 24,
        ytdEarned: 0,
        ytdUsed: 16
      },
      {
        code: 'COMPTIME',
        beginning: 0,
        earned: 0,
        used: 0,
        balance: 20.75,
        ytdEarned: 12,
        ytdUsed: 8
      },
      {
        code: 'ADMNEXMPT',
        beginning: 0,
        earned: 0,
        used: 0,
        balance: 0,
        ytdEarned: 0,
        ytdUsed: 0
      }
    ],
    w4: {
      multipleJobs: false,
      dependents: 2000,
      otherIncome: 0,
      deductions: 0,
      federalStatus: 'S',
      federalExtra: 0,
      stateExemptions: 1,
      stateExtra: 0
    },
    warnings: []
  },
  {
    periodEnd: '2026-07-26',
    adviceDate: '2026-08-07',
    adviceNo: '4518714',
    netPay: 2202.9,
    earnings: [
      {
        code: 'REGWAGES',
        rate: 53.78,
        hours: 80,
        current: 4302.4,
        ytd: 61342.16
      },
      {
        code: 'NONCASH',
        rate: 0,
        hours: 0,
        current: 5,
        ytd: 40
      }
    ],
    deductions: [
      {
        code: 'MEDICARE TX',
        group: 'Tax',
        current: 57.3
      },
      {
        code: 'FEDTAX',
        group: 'Tax',
        current: 352.69
      },
      {
        code: 'STATE TX',
        group: 'Tax',
        current: 104.44
      },
      {
        code: 'COLUMBUS FUL',
        group: 'Tax',
        current: 98.79
      },
      {
        code: 'BALTMORE ADJ',
        group: 'Tax',
        current: 39.52
      },
      {
        code: 'SDIT2307',
        group: 'Tax',
        current: 34.72
      },
      {
        code: 'HEALT FLXSP',
        group: 'Benefit',
        current: 141.67
      },
      {
        code: 'METLIFE DISA',
        group: 'Benefit',
        current: 49.61
      },
      {
        code: 'BENEFITS FOP',
        group: 'Benefit',
        current: 0
      },
      {
        code: 'HEALTHCARE',
        group: 'Benefit',
        current: 214
      },
      {
        code: 'PERS STNDRD',
        group: 'Benefit',
        current: 430.24
      },
      {
        code: 'VOLLEGAL',
        group: 'Other',
        current: 8.25
      },
      {
        code: 'SUPPL LF',
        group: 'Other',
        current: 0.65
      },
      {
        code: 'OHIO DEF457',
        group: 'Other',
        current: 25
      },
      {
        code: 'WRKCOMPSIP',
        group: 'Other',
        current: 0
      },
      {
        code: 'SUPPORT',
        group: 'Other',
        current: 472.62
      },
      {
        code: '(More',
        group: 'Other',
        current: 70
      }
    ],
    totals: {
      gross: 4307.4,
      grossHours: 80,
      deductions: 2099.5,
      taxable: 3496.49,
      net: 2202.9
    },
    leave: [
      {
        code: 'VACLEAVE',
        beginning: 0,
        earned: 4.6,
        used: 0,
        balance: 211.768,
        ytdEarned: 117,
        ytdUsed: 42.25
      },
      {
        code: 'SICKLEAVE',
        beginning: 0,
        earned: 4.6,
        used: 0,
        balance: 318.55,
        ytdEarned: 69,
        ytdUsed: 47
      },
      {
        code: 'PRSLLEAVE',
        beginning: 0,
        earned: 0,
        used: 0,
        balance: 24,
        ytdEarned: 0,
        ytdUsed: 16
      },
      {
        code: 'COMPTIME',
        beginning: 0,
        earned: 0,
        used: 0,
        balance: 20.75,
        ytdEarned: 12,
        ytdUsed: 8
      },
      {
        code: 'ADMNEXMPT',
        beginning: 0,
        earned: 0,
        used: 0,
        balance: 0,
        ytdEarned: 0,
        ytdUsed: 0
      }
    ],
    w4: {
      multipleJobs: false,
      dependents: 2000,
      otherIncome: 0,
      deductions: 0,
      federalStatus: 'S',
      federalExtra: 0,
      stateExemptions: 1,
      stateExtra: 0
    },
    warnings: []
  },
  {
    periodEnd: '2026-08-09',
    adviceDate: '2026-08-21',
    adviceNo: '4525946',
    netPay: 2274.49,
    earnings: [
      {
        code: 'REGWAGES',
        rate: 53.78,
        hours: 80,
        current: 4302.4,
        ytd: 65644.56
      }
    ],
    deductions: [
      {
        code: 'MEDICARE TX',
        group: 'Tax',
        current: 57.23
      },
      {
        code: 'FEDTAX',
        group: 'Tax',
        current: 351.59
      },
      {
        code: 'STATE TX',
        group: 'Tax',
        current: 104.24
      },
      {
        code: 'COLUMBUS FUL',
        group: 'Tax',
        current: 98.67
      },
      {
        code: 'BALTMORE ADJ',
        group: 'Tax',
        current: 39.47
      },
      {
        code: 'SDIT2307',
        group: 'Tax',
        current: 34.67
      },
      {
        code: 'HEALT FLXSP',
        group: 'Benefit',
        current: 141.67
      },
      {
        code: 'METLIFE DISA',
        group: 'Benefit',
        current: 49.61
      },
      {
        code: 'BENEFITS FOP',
        group: 'Benefit',
        current: 0
      },
      {
        code: 'HEALTHCARE',
        group: 'Benefit',
        current: 214
      },
      {
        code: 'PERS STNDRD',
        group: 'Benefit',
        current: 430.24
      },
      {
        code: 'VOLLEGAL',
        group: 'Other',
        current: 8.25
      },
      {
        code: 'SUPPL LF',
        group: 'Other',
        current: 0.65
      },
      {
        code: 'OHIO DEF457',
        group: 'Other',
        current: 25
      },
      {
        code: 'WRKCOMPSIP',
        group: 'Other',
        current: 0
      },
      {
        code: 'SUPPORT',
        group: 'Other',
        current: 472.62
      },
      {
        code: '(More',
        group: 'Other',
        current: 0
      }
    ],
    totals: {
      gross: 4302.4,
      grossHours: 80,
      deductions: 2027.91,
      taxable: 3491.49,
      net: 2274.49
    },
    leave: [
      {
        code: 'VACLEAVE',
        beginning: 0,
        earned: 4.6,
        used: 0,
        balance: 216.368,
        ytdEarned: 121.6,
        ytdUsed: 42.25
      },
      {
        code: 'SICKLEAVE',
        beginning: 0,
        earned: 4.6,
        used: 0,
        balance: 323.15,
        ytdEarned: 73.6,
        ytdUsed: 47
      },
      {
        code: 'PRSLLEAVE',
        beginning: 0,
        earned: 0,
        used: 0,
        balance: 24,
        ytdEarned: 0,
        ytdUsed: 16
      },
      {
        code: 'COMPTIME',
        beginning: 0,
        earned: 0,
        used: 0,
        balance: 20.75,
        ytdEarned: 12,
        ytdUsed: 8
      },
      {
        code: 'ADMNEXMPT',
        beginning: 0,
        earned: 0,
        used: 0,
        balance: 0,
        ytdEarned: 0,
        ytdUsed: 0
      }
    ],
    w4: {
      multipleJobs: false,
      dependents: 2000,
      otherIncome: 0,
      deductions: 0,
      federalStatus: 'S',
      federalExtra: 0,
      stateExemptions: 1,
      stateExtra: 0
    },
    warnings: []
  }
];
