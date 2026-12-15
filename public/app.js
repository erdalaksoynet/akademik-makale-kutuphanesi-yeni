const search = document.querySelector("#search");
const message = document.querySelector("#searchMessage");
document.querySelector("#searchButton").addEventListener("click", () => {
  const term = search.value.trim();
  message.textContent = term
    ? "Arama altyapısı bir sonraki geliştirme aşamasında etkinleştirilecek."
    : "Lütfen aramak istediğiniz makale, yazar veya konuyu yazın.";
});
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((error) => {
      console.error("Service worker kaydedilemedi:", error);
    });
  });
}
