(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  let busy = false;

  function node(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value != null) element.textContent = String(value);
    return element;
  }
  function addLine(parent, label, value) {
    const p = node("p", "notice");
    const strong = node("strong", "green", label + " : ");
    p.append(strong, document.createTextNode(value == null ? "—" : String(value)));
    parent.appendChild(p);
  }
  function formatPick(pick, index) {
    const card = node("article", "prediction");
    const title = node("strong", "", (index + 1) + ". " + pick.home + " — " + pick.away);
    card.appendChild(title);
    addLine(card, "Marché", pick.label);
    addLine(card, "Probabilité du modèle", pick.probability + "%");
    addLine(card, "Cote réelle", pick.odds + " • " + pick.bookmaker);
    addLine(card, "Valeur estimée", pick.expectedReturnPercent + "% • avantage " + pick.edgePercentagePoints + " points");
    if (pick.aiReason) addLine(card, "Justification IA", pick.aiReason);
    if (pick.aiRisk) addLine(card, "Risque signalé", pick.aiRisk);
    addLine(card, "Source / relevé", pick.source + " • " + (pick.observedAt || "horodatage inconnu"));
    addLine(card, "Échantillon", "domicile " + pick.sampleHome + " • extérieur " + pick.sampleAway + " • fournisseurs " + pick.providerCount);
    return card;
  }
  function renderReport(report) {
    const output = $("lab-report-output");
    if (!output || !report) return;
    output.replaceChildren();
    const summary = node("div", "card");
    summary.appendChild(node("h3", "", "Bilan de la réanalyse"));
    addLine(summary, "État", report.status);
    addLine(summary, "Matchs archivés examinés", report.coverage && report.coverage.analysesLoaded);
    addLine(summary, "Matchs à venir", report.coverage && report.coverage.upcomingMatches);
    addLine(summary, "Candidats avec cotes vérifiées ≥1,80", report.coverage && report.coverage.candidatesWithVerifiedOdds);
    addLine(summary, "Matchs transmis à l'IA", report.coverage && report.coverage.upcomingMatchesIncludedForAI);
    addLine(summary, "Pronostics réglés", report.history && report.history.settled);
    addLine(summary, "Réussite historique descriptive", report.history && report.history.hitRatePercent != null ? report.history.hitRatePercent + "%" : "non calculée");
    addLine(summary, "IA", report.ai && report.ai.model ? report.ai.model + " • " + report.ai.status : (report.ai && report.ai.status));
    if (report.ai && report.ai.summary) summary.appendChild(node("p", "notice", report.ai.summary));
    if (report.coverage && (report.coverage.omittedMatches || report.coverage.omittedCandidates)) {
      summary.appendChild(node("p", "error", "Attention : limite de traitement atteinte. Matchs non transmis : " +
        report.coverage.omittedMatches + " • candidats non transmis : " + report.coverage.omittedCandidates));
    }
    output.appendChild(summary);

    const picks = node("div", "card");
    picks.appendChild(node("h3", "", "Sélections retenues par l'IA • cote >1,80"));
    if (Array.isArray(report.selections) && report.selections.length) {
      report.selections.forEach((pick, i) => picks.appendChild(formatPick(pick, i)));
    } else {
      picks.appendChild(node("p", "notice", "Aucune sélection validée. Le laboratoire ne force pas dix propositions lorsque les preuves sont insuffisantes."));
    }
    output.appendChild(picks);

    const coupon = node("div", "card");
    coupon.appendChild(node("h3", "", "Coupon du jour intégré au rapport"));
    const couponItems = Array.isArray(report.coupon) ? report.coupon : [];
    if (!couponItems.length) coupon.appendChild(node("p", "notice", "Aucune proposition ne passe simultanément les seuils probabilité >70% et cote ≥1,30."));
    couponItems.forEach((pick, i) => {
      const item = node("div", "prediction");
      item.appendChild(node("strong", "", (i + 1) + ". " + pick.home + " — " + pick.away));
      addLine(item, "Marché", pick.label);
      addLine(item, "Probabilité / cote", pick.probability + "% / " + pick.odds);
      addLine(item, "Bookmaker", pick.bookmaker);
      coupon.appendChild(item);
    });
    output.appendChild(coupon);

    const history = node("div", "card");
    history.appendChild(node("h3", "", "Contrôle des résultats déjà enregistrés"));
    addLine(history, "Gagnés", report.history && report.history.won);
    addLine(history, "Perdus", report.history && report.history.lost);
    const markets = Array.isArray(report.history && report.history.byMarket) ? report.history.byMarket.slice(0, 12) : [];
    if (markets.length) {
      history.appendChild(node("p", "small", "Résultats par marché (échantillons réglés)"));
      markets.forEach(item => addLine(history, item.market, item.hitRatePercent + "% sur " + item.settled + " pronostics"));
    }
    output.appendChild(history);

    if (report.learning) {
      const learning = node("div", "card");
      learning.appendChild(node("h3", "", "Apprentissage continu piloté par Z.AI"));
      const profile = report.learning.profile || {};
      addLine(learning, "Pronostics réglés analysés", profile.totalSettled);
      addLine(learning, "Réussite historique", profile.overallHitRatePercent == null ? "non calculée" : profile.overallHitRatePercent + "%");
      addLine(learning, "Nouveaux résultats depuis le dernier cycle", profile.newSettledSincePreviousSnapshot == null ? "première mémoire" : profile.newSettledSincePreviousSnapshot);
      addLine(learning, "Échantillon minimal pour signaler une tendance", profile.minimumReliableSample);
      (profile.byMarket || []).slice(0, 10).forEach(item => {
        addLine(learning, item.market, item.hitRatePercent + "% • " + item.settled + " réglés • écart de calibration " +
          (item.calibrationGap == null ? "inconnu" : item.calibrationGap + " points"));
      });
      if (Array.isArray(profile.findings) && profile.findings.length) {
        learning.appendChild(node("h4", "", "Faiblesses détectées"));
        profile.findings.forEach(item => learning.appendChild(node("p", "notice", "• " + item.segment + " — " + item.observation)));
      }
      const proposals = Array.isArray(report.learning.proposals) ? report.learning.proposals : [];
      learning.appendChild(node("h4", "", "Améliorations proposées par Z.AI"));
      if (!proposals.length) learning.appendChild(node("p", "notice", "Aucune nouvelle amélioration proposée sur ce cycle."));
      proposals.forEach(item => {
        const card = node("article", "prediction");
        card.appendChild(node("strong", "", item.title));
        addLine(card, "Problème", item.problem || "—");
        addLine(card, "Hypothèse", item.hypothesis);
        addLine(card, "Test hors ligne", item.testPlan);
        addLine(card, "Métrique cible", item.targetMetric || "à définir");
        addLine(card, "Risque", item.risk || "à examiner");
        addLine(card, "Statut", "proposée • backtest obligatoire • jamais appliquée automatiquement");
        learning.appendChild(card);
      });
      learning.appendChild(node("p", "notice", "La mémoire conserve les résultats et les propositions. Aucune stratégie, cote, probabilité ou règle de production n'est modifiée automatiquement."));
      output.appendChild(learning);
    }

    const warnings = node("div", "card");
    warnings.appendChild(node("h3", "", "Points de vigilance"));
    const list = (report.ai && Array.isArray(report.ai.warnings)) ? report.ai.warnings : [];
    if (!list.length) warnings.appendChild(node("p", "notice", "Aucun avertissement supplémentaire transmis par l'IA."));
    list.forEach(item => warnings.appendChild(node("p", "notice", "• " + item)));
    if (report.ai && Array.isArray(report.ai.rejected) && report.ai.rejected.length) {
      warnings.appendChild(node("h3", "", "Propositions écartées"));
      report.ai.rejected.slice(0, 20).forEach(item => warnings.appendChild(node("p", "small", item.id + " — " + item.reason)));
    }
    output.appendChild(warnings);
  }
  async function loadAtlas() {
    const container = $("basin-atlas-output");
    if (!container) return;
    try {
      const data = await api("/api/analyses");
      const rows = Array.isArray(data.analyses) ? data.analyses : [];
      const latest = rows.find(row => row && row.analysis && row.analysis.outcomeBasinAtlas);
      if (latest && typeof window.renderOutcomeBasinAtlas === "function") {
        window.renderOutcomeBasinAtlas(latest.analysis.outcomeBasinAtlas, container);
      } else if (!latest) {
        container.replaceChildren(node("p", "notice", "Aucune cartographie ATLAS enregistrée. Lance une analyse de match pour alimenter sa carte."));
      }
    } catch (error) {
      container.replaceChildren(node("p", "notice", "ATLAS : lecture de la dernière analyse impossible — " + error.message));
    }
  }
  async function loadStatus() {
    const status = $("lab-status");
    if (!status) return;
    try {
      const data = await api("/api/laboratory/intelligence/status");
      status.replaceChildren();
      addLine(status, "État du laboratoire", data.status);
      addLine(status, "IA dédiée", data.aiConfigured ? "configurée (Z.AI)" : "clé ZAI_API_KEY absente");
      addLine(status, "Telegram", data.telegramConfigured ? "configuré • rapports toutes les 2 heures" : "en attente des secrets Telegram");
      addLine(status, "Objectif", "jusqu'à 10 sélections, cote strictement supérieure à 1,80, sans quota forcé");
      if (data.latest) renderReport(data.latest);
    } catch (error) {
      status.textContent = "Statut indisponible : " + error.message;
    }
    await loadAtlas();
  }
  async function runNow() {
    if (busy) return;
    busy = true;
    const button = $("lab-run-now"), status = $("lab-status");
    if (button) button.disabled = true;
    if (status) status.textContent = "Réanalyse en cours : lecture des analyses, des pronostics, des cotes et des résultats enregistrés, puis contrôle IA. Attends la fin du traitement.";
    try {
      const report = await api("/api/laboratory/intelligence/run", { method: "POST", body: "{}" });
      renderReport(report);
      if (status) status.textContent = "Réanalyse terminée • " + report.coverage.analysesLoaded + " analyses lues • " +
        report.selections.length + " sélection(s) retenue(s) • Telegram : envoi automatique au prochain cycle de 2 heures.";
      await loadAtlas();
    } catch (error) {
      if (status) status.textContent = "Réanalyse interrompue : " + error.message;
    } finally {
      busy = false;
      if (button) button.disabled = false;
    }
  }
  async function testTelegram() {
    const button = $("lab-test-telegram"), status = $("lab-status");
    if (button) button.disabled = true;
    if (status) status.textContent = "Test de connexion Telegram en cours…";
    try {
      await api("/api/laboratory/intelligence/telegram-test", { method: "POST", body: "{}" });
      if (status) status.textContent = "Telegram connecté : message de test envoyé avec succès.";
    } catch (error) {
      if (status) status.textContent = "Test Telegram impossible : " + error.message;
    } finally {
      if (button) button.disabled = false;
    }
  }
  async function loadHistory() {
    try {
      const data = await api("/api/laboratory/intelligence/reports?limit=10");
      const output = $("lab-report-output");
      if (!output) return;
      output.replaceChildren();
      output.appendChild(node("h3", "", "Historique des rapports du laboratoire"));
      (data.reports || []).forEach((report, index) => {
        const card = node("article", "prediction");
        card.appendChild(node("strong", "", (index + 1) + ". " + new Date(report.generatedAt).toLocaleString("fr-FR")));
        addLine(card, "Sélections retenues", (report.selections || []).length);
        addLine(card, "Coupon du jour", (report.coupon || []).length + " proposition(s)");
        addLine(card, "Résultats évalués", report.history && report.history.settled);
        card.addEventListener("click", () => renderReport(report));
        card.style.cursor = "pointer";
        output.appendChild(card);
      });
      if (!(data.reports || []).length) output.appendChild(node("p", "notice", "Aucun rapport enregistré pour le moment."));
    } catch (error) {
      const output = $("lab-report-output");
      if (output) output.textContent = "Historique indisponible : " + error.message;
    }
  }
  document.addEventListener("DOMContentLoaded", () => {
    $("lab-run-now")?.addEventListener("click", runNow);
    $("lab-refresh")?.addEventListener("click", loadStatus);
    $("lab-history")?.addEventListener("click", loadHistory);
    $("lab-test-telegram")?.addEventListener("click", testTelegram);
    document.querySelector('nav button[data-target="advanced-lab"]')?.addEventListener("click", loadStatus);
  });
  window.BET_AGENT_LABORATORY = { loadStatus, runNow, loadHistory };
})();