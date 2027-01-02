(function () {
  "use strict";
  var tour = document.querySelector(".tour");
  if (!tour) { return; }
  var tabs = [].slice.call(tour.querySelectorAll("[role=tab]"));
  var steps = [].slice.call(tour.querySelectorAll("[role=tabpanel]"));
  var auto = matchMedia("(min-width: 900px) and (prefers-reduced-motion: no-preference)").matches && "IntersectionObserver" in window;
  tour.classList.add("live");

  function show(next) {
    tour.style.setProperty("--tab", next);
    tabs.forEach(function (tab, k) {
      var on = k === next;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      steps[k].classList.toggle("on", on);
    });
  }
  function choose(next, focus) {
    auto = false;
    tour.classList.remove("auto");
    show(next);
    if (focus) { tabs[next].focus(); }
  }
  tabs.forEach(function (tab, k) {
    tab.addEventListener("click", function () { choose(k); });
    tab.addEventListener("keydown", function (event) {
      var move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (move) { event.preventDefault(); choose((k + move + tabs.length) % tabs.length, true); }
    });
    tab.addEventListener("animationend", function () { if (auto) { show((k + 1) % tabs.length); } });
  });
  tour.querySelectorAll("[data-next]").forEach(function (button) {
    button.addEventListener("click", function () {
      choose(Number(button.getAttribute("data-next")), true);
      tour.scrollIntoView({ block: "start" });
    });
  });
  function fromHash() {
    var k = steps.map(function (step) { return "#" + step.id; }).indexOf(location.hash);
    if (k >= 0) { choose(k); tour.scrollIntoView({ block: "start" }); }
  }
  show(0);
  fromHash();
  addEventListener("hashchange", fromHash);
  if (auto) {
    tour.classList.add("auto");
    new IntersectionObserver(function (seen) {
      tour.classList.toggle("away", !seen[seen.length - 1].isIntersecting);
    }, { threshold: 0.2 }).observe(tour);
  }
})();
