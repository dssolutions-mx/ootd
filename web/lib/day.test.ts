import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comfortSentence, daySentence, eveningTemp, momentStates, withLogged } from './day.ts';

test('the day reads as a sentence; one moment keeps the old wording', () => {
  assert.equal(daySentence(['gym', 'office', 'dinner']), 'The gym, then the office, then dinner.');
  assert.equal(daySentence(['casual', 'dinner']), 'A casual day, then dinner.');
  assert.equal(daySentence(['office']), 'An office day.');
  assert.equal(daySentence(['casual']), 'A casual day.');
  assert.equal(daySentence(['wedding']), 'A wedding day.');
});

test('strip states: logged, then the first one not logged is next, the rest later', () => {
  assert.deepEqual(momentStates([{ worn: {} }, { worn: null }, { worn: null }]), ['logged', 'next', 'later']);
  assert.deepEqual(momentStates([{ worn: null }, { worn: {} }, { worn: null }]), ['next', 'logged', 'later']);
  assert.deepEqual(momentStates([{ worn: {} }, { worn: {} }]), ['logged', 'logged']);
});

test('outfits logged for a moment outside the day still show, oldest first', () => {
  const logged = [{ occasion: 'formal' }, { occasion: 'office' }, { occasion: 'travel' }]; // newest first
  assert.deepEqual(withLogged(['gym', 'office'], logged), ['gym', 'office', 'travel', 'formal']);
  assert.deepEqual(withLogged(['office'], []), ['office']);
});

test('evening temperature and comfort in words', () => {
  assert.equal(eveningTemp({ date: '2026-12-10', temp_min_c: 6.3, temp_max_c: 14.8, precipitation_probability: 0, weather_code: 0, summary: 'clear' }), 11);
  assert.equal(comfortSentence(0), null);
  assert.equal(comfortSentence(2), 'You run about 2° cold, so outfits lean warmer.');
  assert.equal(comfortSentence(-1), 'You run about 1° warm, so outfits lean lighter.');
});
