// The choices on the page, and the words the journal listens for.
// Each choice: [label, results it is offered for, words to listen for]
// Results: 1 Good profit, 2 Good loss, 3 Bad profit, 4 Bad loss
(function () {
  const RESULTS = [
    { label: 'Good profit', sub: 'Followed my plan, made money', good: true },
    { label: 'Good loss', sub: 'Followed my plan, lost money', good: true },
    { label: 'Bad profit', sub: 'Broke my plan, made money', good: false },
    { label: 'Bad loss', sub: 'Broke my plan, lost money', good: false }
  ];

  const STAGES = [
    { name: 'Before entry',
      feel: [['Calm', '1234', /\bcalm\b/i], ['Focused', '1234', /\bfocus/i], ['Confident', '1234', /\bconfident\b/i], ['FOMO', '1234', /\bfomo\b|missing out/i], ['Greedy', '1234', /\bgreed/i], ['Bored', '1234', /\bbored/i], ['Tired', '1234', /\btired|sleepy/i]],
      good: [['Waited for my setup', '12', /waited for/i], ['Right size', '12', /right size|normal size/i], ['Stop-loss decided', '12', /stop.?loss (was )?(decided|planned)|decided (my |the )?stop/i]],
      slip: [['Impulsive entry', '34', /impuls|without thinking|jumped in\b/i], ['Chased the price', '34', /\bchas(ed|ing)/i], ['Recovery mode', '34', /\brecovery|revenge|win (it|that) back|money back/i], ['Size too big', '34', /double size|too big|oversize|extra lots/i], ['No stop-loss', '34', /\b(no|without( a)?) stop/i]] },
    { name: 'In the trade',
      feel: [['Patient', '12', /\bpatient/i], ['Excited', '13', /\bexcited/i], ['Trusted my plan', '12', /trusted my/i], ['Nervous', '1234', /anxious|nervous|\btense\b/i], ['Fearful', '34', /\bfear|scared|afraid/i], ['Hopeful', '24', /\bhop(ed|ing|eful)/i], ['Panicked', '4', /\bpanic/i]],
      good: [['Respected my stop-loss', '12', /(respected|followed|kept) (my |the )?stop/i], ['Let the winner run', '1', /winner run|let it run/i], ['Stayed on my timeframe', '12', /(stayed|stuck) (on|to|with) my time ?frame/i], ['Did not add to a loser', '2', null]],
      slip: [["Couldn't accept the loss", '4', /(couldn.?t|can.?t|could not|cannot|didn.?t want to) (accept|take|book) (the |a |my )?loss/i], ['Moved my stop-loss', '34', /(moved|removed|shifted|widened) (my |the )?stop/i], ['Dropped to a lower timeframe', '34', /(lower|smaller) time ?frame|\b(one|1|three|3)[- ]?min/i], ['Glued to the screen', '34', /\bglued|screen ?time|staring|kept watching/i], ['Wanted to see green', '34', /\b(see|wanted|want)\b.{0,25}\bgreen\b/i]] },
    { name: 'After exit',
      feel: [['Happy', '1', /\bhappy/i], ['Grateful', '1', /\bgrat(eful|itude)/i], ['Thankful', '12', /\bthankful/i], ['Proud', '12', /\bproud/i], ['At peace', '12', /at peace|\bsatisfied/i], ['Disappointed but okay', '2', /\bdisappointed/i], ['Relieved', '3', /\brelie(f|ved)/i], ['Lucky', '3', /\bluck/i], ['Guilty', '3', /\bguilt/i], ['Overconfident', '3', /\boverconfident|invincible/i], ['Regret', '34', /\bregret/i], ['Frustrated', '4', /\bfrustrat|irritat/i], ['Angry', '4', /\bangry/i]],
      good: [['My study worked', '12', /(study|analysis) (has )?worked/i], ['Exited at my target', '1', /at (my |the )?target|target (got |was )?hit/i], ['Exited at my stop-loss', '2', /exited (at|with) (my |the )?(stop|sl\b)|stop.?loss.{0,14}\bhit/i], ['My risk plan worked', '2', /risk plan worked/i], ['Accepted the loss', '24', /accepted (the|my) (result|loss)/i], ['Stopped for the day', '1234', /stopped (trading )?for the day/i], ['I know what to fix', '34', /what to fix/i]],
      slip: [['Exited too early', '3', /(exited|booked|sold|got out) (too |very )early/i], ['Held too long', '4', /held (it |on )?(for )?too long/i], ['Jumped into another trade', '34', /straight back in|another trade right away/i]] }
  ];

  const LOST = /lost (some )?money|(made|took|booked|small|big) (a )?(small |big )?loss\b|stop.?loss.{0,14}\bhit|\bin loss|\blost (rs\.? ?|₹ ?)?\d/i;
  const WON = /\bin profit|(made|booked) (a |some |good |small |big )*(money|profit)|\bprofitable|target (got |was )?hit/i;
  // An amount counts as the day's total only when I also say "today" or "for the day" in that sentence.
  const AMOUNT = /\b(down|lost|loss of|up|made|profit of)\s*(?:by |about |around )?(?:rs\.?|₹|rupees)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakhs?|lacs?)?\b(?!\s*(?:points?|lots?|shares?|trades?|%|percent))/i;

  const tidy = (text) => text.replace(/\bover[ -]confident/gi, 'overconfident').replace(/\brs\.\s*/gi, 'rs ');

  // True when the words are there and "not", "never" or "didn't" is not just before them.
  function heard(re, text) {
    if (!re) return false;
    const clean = tidy(text);
    for (const m of clean.matchAll(new RegExp(re.source, 'gi'))) {
      if (!/(\bnot|\bnever|n['’]t) (\w+ )?$/i.test(clean.slice(0, m.index))) return true;
    }
    return false;
  }

  function dayAmount(text) {
    for (const sentence of tidy(text).split(/[.!?](?=\s|$)|\n/)) {
      if (!/\btoday\b|\b(for|on) the day\b|\boverall\b/i.test(sentence)) continue;
      const m = sentence.match(AMOUNT);
      if (!m) continue;
      const unit = (m[3] || '').toLowerCase();
      const times = !unit ? 1 : unit[0] === 'l' ? 100000 : 1000;
      const value = Math.round(Number(m[2].replace(/,/g, '')) * times * 100) / 100;
      if (value > 0) return { value: /down|los/i.test(m[1]) ? -value : value, sentence };
    }
    return null;
  }

  function guessResult(raw, slips) {
    const text = tidy(raw);
    const said = text.match(/\b(good|bad) (profit|loss)\b/i);
    if (said) return said[1][0].toUpperCase() + said[1].slice(1).toLowerCase() + ' ' + said[2].toLowerCase();
    const money = (t) => { const l = heard(LOST, t), w = heard(WON, t); return l === w ? null : l ? 'loss' : 'profit'; };
    const day = dayAmount(text);
    const kind = (day && money(text.replace(day.sentence, ' '))) || money(text);
    return kind && (slips ? 'Bad ' : 'Good ') + kind;
  }

  window.JOURNAL_WORDS = { RESULTS, STAGES, heard, dayAmount, guessResult };
})();
