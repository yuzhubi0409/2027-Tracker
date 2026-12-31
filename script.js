document.querySelectorAll(".month").forEach((month) => {
  month.addEventListener("click", () => {
    document.querySelector(".month.active")?.classList.remove("active");
    month.classList.add("active");
  });
});

document.querySelectorAll(".nav-item").forEach((item) => {
  item.addEventListener("click", (event) => {
    event.preventDefault();
    document.querySelector(".nav-item.active")?.classList.remove("active");
    item.classList.add("active");
  });
});

const saveButton = document.querySelector(".save-button");
const reflection = document.querySelector(".reflection-card textarea");

saveButton.addEventListener("click", () => {
  const originalText = saveButton.textContent;
  saveButton.textContent = reflection.value.trim() ? "Saved ✓" : "Write something first";
  setTimeout(() => {
    saveButton.textContent = originalText;
  }, 1800);
});
