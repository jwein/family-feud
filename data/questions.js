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
      name: "Cringe",
      question: 'Name something that is cringe in 2027',
      answers: [
        { text: '6-7', points: 46 },
        { text: 'Huss huss huss', points: 20 },
        { text: 'Using AI', points: 16 },
        { text: 'Hugging a parent or teacher at school', points: 10 },
        { text: 'Saying rizz or swag', points: 4 },
        { text: 'Anything your parents do', points: 4 },
      ],
    },
    {
      name: "Cool in the 90s",
      question: 'Name something you think was cool in the 90s',
      answers: [
        { text: 'Skateboarding', points: 39 },
        { text: 'Having lots of CDs', points: 25 },
        { text: 'Wearing baggy jeans', points: 15 },
        { text: 'Grunge', points: 12 },
        { text: 'Showing your belly button', points: 9 },
      ],
    },
    {
      name: "Backpack",
      question: 'Name something you would find in a backpack',
      answers: [
        { text: 'Lunchbox', points: 26 },
        { text: 'Water bottle', points: 20 },
        { text: 'Notebook', points: 15 },
        { text: 'Trash', points: 13 },
        { text: 'Pens/pencils', points: 10 },
        { text: 'Smartphone', points: 8 },
        { text: 'Gum/candy/snacks', points: 5 },
        { text: 'Money', points: 3 },
      ],
    },
    {
      name: "Forgot at school",
      question: 'Name something your kid is likely to forget at school',
      answers: [
        { text: 'Lunchbox', points: 36 },
        { text: 'Jacket', points: 22 },
        { text: 'Homework', points: 16 },
        { text: 'Backpack', points: 12 },
        { text: 'Water bottle', points: 9 },
        { text: 'The plan for after school', points: 5 },
      ],
    },
    {
      name: "Parkfield",
      question: 'Name something you find at Parkfield',
      answers: [
        { text: 'Monkeybread', points: 26 },
        { text: 'The dogs', points: 26 },
        { text: 'The hot tub', points: 16 },
        { text: 'The pool', points: 13 },
        { text: 'Horses', points: 9 },
        { text: 'The soap in the bathrooms', points: 6 },
        { text: 'Mountain Dew Apple Dumplings', points: 4 },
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
