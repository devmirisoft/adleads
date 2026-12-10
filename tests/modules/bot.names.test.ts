import { describe, expect, it } from 'vitest';
import { isNotAName, parseNameAge, pickOption } from '../../src/modules/bot/utils';

describe('bot list answers', () => {
  const items = [
    { id: 'a', name: 'Evening Mon–Fri' },
    { id: 'b', name: 'Morning Mon–Fri' },
    { id: 'c', name: 'Weekend' },
  ];
  const pick = (msg: { text?: string; replyId?: string }) => pickOption(items, msg)?.id;

  it.each([
    [{ replyId: 'b' }, 'b'],
    [{ text: 'weekend' }, 'c'],
    [{ text: '2' }, 'b'],
    [{ text: 'the evening batch pls' }, 'a'],
    [{ text: 'Mon–Fri' }, undefined], // two options match
    [{ text: '9' }, undefined],
    [{ text: 'ok' }, undefined],
    [{ replyId: 'gone-row', text: 'Weekend' }, undefined], // a tapped old row never fuzzy-matches
  ])('%o → %s', (msg, id) => expect(pick(msg)).toBe(id));
});

describe('bot name check', () => {
  it.each(['Hi', 'Hei', 'hiii', 'Heyyy', 'HELLO', 'Aloha', 'Namaste', 'Good morning', 'Hello sir'])(
    'rejects %s',
    (text) => expect(isNotAName(text)).toBe(true),
  );

  it.each(['Rahul Sharma', 'Aditya', 'Hiten', 'Heidi', 'Hai Nguyen', 'राहुल शर्मा'])(
    'accepts %s',
    (text) => expect(isNotAName(text)).toBe(false),
  );
});

describe('bot name + age split', () => {
  it.each([
    // the replies from real chats
    ['Name Jasveer kaur', 'Jasveer kaur', undefined],
    ['Age42', '', 42],
    ['Heena ...age 29', 'Heena', 29],
    // name lead-ins
    ['My name is Rahul Sharma.', 'Rahul Sharma', undefined],
    ['Hi, I am Simran', 'Simran', undefined],
    ['Hello sir my name is Aman', 'Aman', undefined],
    ['Myself Gurpreet Kaur', 'Gurpreet Kaur', undefined],
    ['Mera naam Rahul hai', 'Rahul', undefined],
    ['This is Neha here', 'Neha', undefined],
    ['Name: Jasveer Kaur, Age: 42', 'Jasveer Kaur', 42],
    ['Mera naam Jasveer Kaur hai, umar 42 saal', 'Jasveer Kaur', 42],
    // age shapes
    ['Rahul Sharma 35', 'Rahul Sharma', 35],
    ['Heena-29', 'Heena', 29],
    ['42 years old', '', 42],
    ['I am 42', '', 42],
    ['My age is 38', 'My', 38],
    ['age 150', 'age 150', undefined], // out of range: left in, so the name check fails
    ['12/05/1984', '12/05/1984', undefined], // a date is not an age
    ['9812345678', '9812345678', undefined],
    // names that must survive untouched
    ['Imran Khan', 'Imran Khan', undefined],
    ['Namrata', 'Namrata', undefined],
    ['Hai Nguyen', 'Hai Nguyen', undefined],
    ["Anne-Marie D'Souza", "Anne-Marie D'Souza", undefined],
    ['R. K. Sharma', 'R. K. Sharma', undefined],
    ['What is the fee?', 'What is the fee?', undefined],
  ])('%s → %o, %o', (text, name, age) => expect(parseNameAge(text)).toEqual({ name, age }));

  it('leftovers like "My" or a bare "Age" are not names', () => {
    expect(isNotAName(parseNameAge('My age is 38').name)).toBe(true);
    expect(isNotAName(parseNameAge('Age').name)).toBe(true);
    expect(parseNameAge('Name').name).toBe('');
  });
});
