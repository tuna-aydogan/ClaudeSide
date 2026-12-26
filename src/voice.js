// Runs in a tab, because Zen refuses the question about the model download when it comes from the sidebar.
const $ = (id) => document.getElementById(id);
let model;

async function showModel() {
  const ready = (await SpeechRecognition.available(model)) === "available";
  $("modelState").textContent = ready ? t("ready") : "";
  $("download").disabled = ready;
}
$("download").addEventListener("click", async () => {
  $("modelState").textContent = t("downloading");
  const ok = await SpeechRecognition.install(model).catch(() => false);
  await showModel();
  if (!ok) $("modelState").textContent = t("downloadFailed");
});
$("microphone").addEventListener("click", async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();
    $("microphoneState").textContent = t("ready");
  } catch (e) {
    $("microphoneState").textContent = e.name === "NotFoundError" ? t("noMicrophone") : t("denied");
  }
});
(async () => {
  await loadLanguage();
  translatePage();
  model = { langs: [LANGUAGES[lang][1]], processLocally: true };
  showModel();
})();
