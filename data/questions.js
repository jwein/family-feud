// =============================================================================
// SAMPLE CONTENT - placeholder survey questions for testing only.
// Replace everything below with the real game-night set before playing.
//
// Format rules (the host page checks these on load and names any bad entry):
//   - title:     the name shown on the board and host screens.
//   - rounds:    one entry per main round, each with 3 to 8 answers.
//   - name:      optional short label for a round, shown on the board beside
//                the round number for the whole round (keep it to a few words).
//   - fastMoney: exactly 5 questions, same shape as a round.
//   - answers:   listed highest points first; points are whole numbers above 0.
// =============================================================================

export default {
  title: 'Friends Feud',

  rounds: [
    {
      name: "Packing",
      question: '[SAMPLE] Name something people forget to pack for a trip',
      answers: [
        { text: 'Phone charger', points: 34 },
        { text: 'Toothbrush', points: 26 },
        { text: 'Underwear', points: 14 },
        { text: 'Pyjamas', points: 9 },
        { text: 'Sunscreen', points: 7 },
        { text: 'Umbrella', points: 4 },
      ],
    },
    {
      name: "Running Late",
      question: '[SAMPLE] Name a reason someone might be late to a party',
      answers: [
        { text: 'Traffic', points: 38 },
        { text: 'Could not pick an outfit', points: 24 },
        { text: 'Got lost', points: 15 },
        { text: 'Lost track of time', points: 12 },
      ],
    },
    {
      name: "Junk Drawer",
      question: '[SAMPLE] Name something you would find in a junk drawer',
      answers: [
        { text: 'Batteries', points: 25 },
        { text: 'Scissors', points: 19 },
        { text: 'Tape', points: 15 },
        { text: 'Pens', points: 13 },
        { text: 'Rubber bands', points: 10 },
        { text: 'Takeout menus', points: 8 },
        { text: 'Old keys', points: 5 },
        { text: 'Loose change', points: 3 },
      ],
    },
    {
      name: "Finger Food",
      question: '[SAMPLE] Name a food people eat with their hands',
      answers: [
        { text: 'Pizza', points: 36 },
        { text: 'Burger', points: 22 },
        { text: 'Fries', points: 16 },
        { text: 'Tacos', points: 12 },
        { text: 'Chicken wings', points: 9 },
      ],
    },
    {
      name: "Can't Sleep",
      question: '[SAMPLE] Name something people do when they cannot fall asleep',
      answers: [
        { text: 'Scroll on their phone', points: 33 },
        { text: 'Watch TV', points: 21 },
        { text: 'Read a book', points: 17 },
        { text: 'Count sheep', points: 11 },
        { text: 'Get a snack', points: 8 },
        { text: 'Drink warm milk', points: 5 },
        { text: 'Listen to music', points: 3 },
      ],
    },
    {
      name: "House Guests",
      question: '[SAMPLE] Name something a house guest should never do',
      answers: [
        { text: 'Overstay their welcome', points: 30 },
        { text: 'Snoop through drawers', points: 24 },
        { text: 'Leave a mess', points: 18 },
        { text: 'Raid the fridge', points: 13 },
        { text: 'Show up unannounced', points: 8 },
        { text: 'Bring an uninvited plus-one', points: 5 },
      ],
    },
  ],

  fastMoney: [
    {
      question: '[SAMPLE] Name a popular pizza topping',
      answers: [
        { text: 'Pepperoni', points: 41 },
        { text: 'Mushrooms', points: 18 },
        { text: 'Sausage', points: 13 },
        { text: 'Extra cheese', points: 11 },
        { text: 'Pineapple', points: 8 },
        { text: 'Olives', points: 5 },
      ],
    },
    {
      question: '[SAMPLE] Name an animal you might see at a farm',
      answers: [
        { text: 'Cow', points: 37 },
        { text: 'Chicken', points: 22 },
        { text: 'Pig', points: 17 },
        { text: 'Horse', points: 12 },
        { text: 'Sheep', points: 7 },
        { text: 'Goat', points: 4 },
      ],
    },
    {
      question: '[SAMPLE] Name something you do first thing in the morning',
      answers: [
        { text: 'Check your phone', points: 35 },
        { text: 'Brush your teeth', points: 23 },
        { text: 'Make coffee', points: 19 },
        { text: 'Shower', points: 11 },
        { text: 'Hit snooze', points: 9 },
      ],
    },
    {
      question: '[SAMPLE] Name a month with nice weather',
      answers: [
        { text: 'May', points: 31 },
        { text: 'June', points: 25 },
        { text: 'September', points: 17 },
        { text: 'April', points: 13 },
        { text: 'October', points: 9 },
      ],
    },
    {
      question: '[SAMPLE] Name something people buy at a movie theater',
      answers: [
        { text: 'Popcorn', points: 52 },
        { text: 'Soda', points: 21 },
        { text: 'Candy', points: 15 },
        { text: 'Nachos', points: 7 },
        { text: 'Hot dog', points: 3 },
      ],
    },
  ],
};
