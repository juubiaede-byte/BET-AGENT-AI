# Forecast Research Engine 1.0

## Purpose
Add a transparent research layer to the existing Poisson match analysis. It asks a different question from the base model: **does the predicted favourite remain the favourite when the goal-rate assumptions are perturbed?**

## New methods
1. **Empirical-Bayes-style shrinkage.** The attack and concession averages are pulled toward a pooled goal-rate prior estimated from the two supplied form samples. The prior strength is currently four pseudo-matches. This is a regularisation heuristic, not a fitted Bayesian posterior from a league-wide training set.
2. **25-scenario stress test.** Home and away expected-goal rates are independently varied by -20%, -10%, 0%, +10% and +20%. The engine reports ranges for 1X2, over 2.5 and BTTS.
3. **Favourite stability.** It measures how often the leading 1X2 outcome remains the same across the 25 scenarios.
4. **Leave-one-out influence scan.** It removes each recent goals-for/goals-against observation in turn and reports the largest rate changes, highlighting form samples dominated by one unusual result.
5. **Score-distribution diagnostics.** It reports the five most probable scorelines and the probability mass captured by the finite score grid.
6. **Explicit uncertainty labels.** It warns about short samples, unstable favourites and influential observations.

## Integration
The research object is attached to the existing analysis response as `analysis.forecastResearch`, and rendered in the analysis screen. It is available for manual and scheduled analyses because it is computed inside the existing `analyzeMatch` path.

## Guardrails
- No new API, secret, database table, connector or paid service.
- No external data calls.
- No automated wager recommendation.
- No claim of predictive superiority or profitability.
- The model is marked `experimental_unvalidated`.
- Scenario ranges are stress-test ranges, **not** confidence intervals.
- The prior strength and perturbation bands are explicit research assumptions and require future walk-forward tuning.
- No tests or deployment were run in this delivery, as requested.

## Research foundations
- Dixon & Coles (1997), dynamic Poisson score modelling: https://www.ajbuckeconbikesail.net/wkpapers/Airports/MVPoisson/soccer_betting.pdf
- Domain-driven probability identification from betting odds (2025): https://www.mdpi.com/2227-7390/13/24/3976
- Football outcome forecasting and probability calibration (2026): https://journals.sagepub.com/doi/10.1177/22150218261416681

The new engine does not reproduce these papers' fitted models. It borrows the research discipline of explicit probability modelling, sensitivity analysis and calibration awareness, while staying within the app's current data constraints.
