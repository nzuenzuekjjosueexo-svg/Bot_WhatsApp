/**
 * Helper délai anti-ban : met en pause l'exécution pendant `ms` millisecondes.
 * @param {number} ms - durée en millisecondes
 * @returns {Promise<void>}
 */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = { sleep };
