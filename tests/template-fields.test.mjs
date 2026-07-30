import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPeople, calculateTotal, calculateBudgetTotal } from '../src/template-fields.mjs';

test('formats participants with company and title for the fixed Word templates', () => {
  const text = formatPeople([
    { name: '张三', company: '示例公司', title: '总经理' },
    { name: '李四', company: '示例公司', title: '' },
  ]);

  assert.equal(text, '张三 示例公司 总经理\n李四 示例公司');
});

test('calculates the liquor line total from quantity and unit price', () => {
  assert.equal(calculateTotal('2', '373.25'), '746.50');
});

test('sums every filled entertainment budget line', () => {
  assert.equal(calculateBudgetTotal([{ amount: '1500' }, { amount: '760.50' }, { amount: '' }]), '2260.50');
});
