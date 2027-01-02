(function () {
  "use strict";
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) { return; }
  document.querySelectorAll(".device").forEach(function (device) {
    var shots = device.querySelectorAll(".screen img");
    if (shots.length < 2) { return; }
    var hold = Number(device.getAttribute("data-hold")) || 2600;
    var now = 0, timer = null, visible = false;
    var tap = document.createElement("i");
    tap.className = "tap";
    device.querySelector(".screen").appendChild(tap);

    function run() { clearTimeout(timer); if (visible && !document.hidden) { timer = setTimeout(press, hold); } }
    function press() {
      var at = shots[now].getAttribute("data-tap").split(" ");
      tap.style.left = at[0] + "%";
      tap.style.top = at[1] + "%";
      tap.classList.add("on");
      timer = setTimeout(function () {
        var next = (now + 1) % shots.length;
        shots[next].classList.add("on");
        shots[now].classList.remove("on");
        now = next;
        tap.classList.remove("on");
        run();
      }, 620);
    }
    function stop() { clearTimeout(timer); tap.classList.remove("on"); }
    new IntersectionObserver(function (seen) {
      visible = seen[seen.length - 1].isIntersecting;
      if (visible) { run(); } else { stop(); }
    }, { threshold: 0.25 }).observe(device);
    document.addEventListener("visibilitychange", function () { if (document.hidden) { stop(); } else { run(); } });
  });
})();

(function () {
  "use strict";
  function close(except) {
    document.querySelectorAll(".deal details[open]").forEach(function (menu) { if (menu !== except) { menu.open = false; } });
  }
  document.addEventListener("click", function (event) { close(event.target.closest(".deal details")); });
  document.addEventListener("keydown", function (event) { if (event.key === "Escape") { close(null); } });
})();
