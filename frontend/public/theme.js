(function () {
        var root = document.documentElement, theme = "dark";
        try {
          var saved = localStorage.getItem("devtrace.ui.theme");
          if (saved === "light") theme = "light";
          else if (saved === "system" && window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) theme = "light";
        } catch (error) { /* storage unavailable: keep the default */ }
        root.setAttribute("data-theme", theme);
        root.style.colorScheme = theme;
      })();
