import { currentPath } from "./state.js";
import { handleChange, handleClick, handleInput, handleSubmit } from "./actions.js";
import { renderView } from "./views.js";

const root = document.querySelector("#app");

function render() {
  root.innerHTML = renderView(currentPath());
  document.title = document.querySelector(".page-title")?.textContent
    ? `${document.querySelector(".page-title").textContent} | NCGTC`
    : "NCGTC Scheme Directory";
}

function navigate(destination) {
  const url = new URL(destination, location.origin);
  history.pushState({}, "", `${url.pathname}${url.search}${url.hash}`);
  render();
  window.scrollTo({ top: 0, behavior: "instant" });
}

document.addEventListener("click", async (event) => {
  const link = event.target.closest("a[data-nav]");
  if (link && link.origin === location.origin && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    navigate(`${link.pathname}${link.search}${link.hash}`);
    return;
  }
  const action = event.target.closest("[data-action]");
  if (action) {
    event.preventDefault();
    await handleClick(action, { render, navigate });
  }
});

document.addEventListener("submit", async (event) => {
  const form = event.target.closest("form[data-form]");
  if (!form) return;
  event.preventDefault();
  await handleSubmit(form, { render, navigate });
});

document.addEventListener("change", (event) => {
  handleChange(event.target, { render, navigate });
});

document.addEventListener("input", (event) => {
  handleInput(event.target);
});

window.addEventListener("popstate", render);
render();
