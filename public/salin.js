/** Menghidupkan semua tombol "Copy code" di halaman. */
export function pasangSalin() {
  for (const tombol of document.querySelectorAll(".kode .salin")) {
    tombol.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(tombol.parentElement.querySelector("code").textContent);
        tombol.textContent = "Copied";
      } catch {
        tombol.textContent = "Couldn't copy";
      }
      setTimeout(() => (tombol.textContent = "Copy code"), 1800);
    });
  }
}
