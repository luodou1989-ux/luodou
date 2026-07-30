export function formatPeople(people) {
  return people
    .filter((person) => person.name?.trim())
    .map((person) => [person.name, person.company, person.title].filter(Boolean).join(' '))
    .join('\n');
}

export function calculateTotal(quantity, unitPrice) {
  const total = Number(quantity || 0) * Number(unitPrice || 0);
  return total.toFixed(2);
}

export function calculateBudgetTotal(lines) {
  return lines.reduce((total, line) => total + Number(line.amount || 0), 0).toFixed(2);
}
