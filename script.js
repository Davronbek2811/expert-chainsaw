const humanBtn = document.getElementById('humanBtn');
const status = document.getElementById('status');
const resetBtn = document.getElementById('resetBtn');
const toggleTheme = document.getElementById('toggleTheme');


humanBtn.addEventListener('click', () => {
    humanBtn.disabled = true;
    humanBtn.classList.add('opacity-60');
    status.textContent = '✅ Tasdiqlandi — siz inson ekansiz.';
    status.className = 'mt-4 text-sm text-green-500';



});

resetBtn.addEventListener('click', () => {
    humanBtn.disabled = false;
    humanBtn.classList.remove('opacity-60');
    status.textContent = '';
});