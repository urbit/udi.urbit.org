// The disclosure and fragment links also work without JavaScript.
const menu = document.querySelector('.section-menu');

function dismiss(event) {
  if (!menu.contains(event.target)) menu.open = false;
}

document.addEventListener('click', dismiss);
document.addEventListener('focusin', dismiss);
menu.querySelector('nav').addEventListener('click', event => {
  if (event.target.closest('a')) menu.open = false;
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.open) {
    menu.open = false;
    menu.querySelector('summary').focus();
  }
});
