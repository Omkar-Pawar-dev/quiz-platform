const formatDetails = {
  classic: {
    title: "Classic",
    description:
      "You host one question at a time. Everyone answers the same round, then you reveal the answer and move to the leaderboard.",
    note: "Choose Classic when you want to lead the game together from the host screen.",
  },
  race: {
    title: "Race to Finish",
    description:
      "Players move through questions at their own pace under one quiz timer. They see their progress, but not the correct answers during the race.",
    note: "Use HTTPS image URLs for every image question in Race to Finish. Uploaded local images must be replaced before launch.",
  },
  teams: {
    title: "Teams",
    description:
      "Teams are an optional play format that works with Classic or Race to Finish. Players choose or create a team in the lobby before the quiz starts.",
    note: "Team standings use the average score across team members. You set team size and whether solo players are allowed.",
  },
};

const formatTitle = document.querySelector("#format-title");
const formatDescription = document.querySelector("#format-description");
const formatNote = document.querySelector("#format-note");
const formatChoices = document.querySelectorAll("[data-format]");

for (const choice of formatChoices) {
  choice.addEventListener("click", () => {
    const details = formatDetails[choice.dataset.format];
    if (!details) return;

    for (const button of formatChoices) {
      button.setAttribute("aria-pressed", String(button === choice));
    }
    formatTitle.textContent = details.title;
    formatDescription.textContent = details.description;
    formatNote.textContent = details.note;
  });
}

const setupProgress = document.querySelector("#setup-progress");
const setupProgressText = document.querySelector("#setup-progress-text");
const setupChecks = document.querySelectorAll(".checklist input[type='checkbox']");

for (const checkbox of setupChecks) {
  checkbox.addEventListener("change", () => {
    const completed = [...setupChecks].filter((check) => check.checked).length;
    setupProgress.value = completed;
    setupProgressText.textContent = `${completed} of ${setupChecks.length} steps checked`;
  });
}
