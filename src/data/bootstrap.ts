import { createFeedMetadata, address, type CID, type FeedMetadata } from '../catalog/types';
import { FEED_CATALOG } from './feed-catalog';

export const BOOTSTRAP_ADDRESS = address('0x0000000000000000000000000000000000000001');
export const ORIGIN_ONLY_CID = 'origin:fetch-from-source' as CID;
/** @deprecated Use ORIGIN_ONLY_CID. */
export const PLACEHOLDER_CID = ORIGIN_ONLY_CID;
export function isOriginOnly(feedCid: CID | string): boolean {
  return feedCid === ORIGIN_ONLY_CID || feedCid.startsWith('origin:');
}

export type BootstrapFeedKey = keyof typeof FEED_CATALOG;
export function createBootstrapFeed(key: BootstrapFeedKey): FeedMetadata {
  const definition = structuredClone(FEED_CATALOG[key]);
  return createFeedMetadata({ ...definition, cid: ORIGIN_ONLY_CID,
    contributorAddress: BOOTSTRAP_ADDRESS, pricing: { type: 'free' },
    coverage: { ...definition.coverage, end: 'end' in definition.coverage ? definition.coverage.end : Date.now() } });
}

// Compatible factories; definitions and ordering live only in feed-catalog.ts.
export const createBitcoinFeed = (): FeedMetadata => createBootstrapFeed('createBitcoinFeed');
export const createGoldFeed = (): FeedMetadata => createBootstrapFeed('createGoldFeed');
export const createGSCPIFeed = (): FeedMetadata => createBootstrapFeed('createGSCPIFeed');
export const createFedFundsRateFeed = (): FeedMetadata => createBootstrapFeed('createFedFundsRateFeed');
export const createCPIFeed = (): FeedMetadata => createBootstrapFeed('createCPIFeed');
export const createUnemploymentRateFeed = (): FeedMetadata => createBootstrapFeed('createUnemploymentRateFeed');
export const createGoldPriceFREDFeed = (): FeedMetadata => createBootstrapFeed('createGoldPriceFREDFeed');
export const createSP500Feed = (): FeedMetadata => createBootstrapFeed('createSP500Feed');
export const createWTIOilFeed = (): FeedMetadata => createBootstrapFeed('createWTIOilFeed');
export const createDollarIndexFeed = (): FeedMetadata => createBootstrapFeed('createDollarIndexFeed');
export const createEthereumFeed = (): FeedMetadata => createBootstrapFeed('createEthereumFeed');
export const createSolanaFeed = (): FeedMetadata => createBootstrapFeed('createSolanaFeed');
export const createNYCWeatherFeed = (): FeedMetadata => createBootstrapFeed('createNYCWeatherFeed');
export const createLAWeatherFeed = (): FeedMetadata => createBootstrapFeed('createLAWeatherFeed');
export const createChicagoWeatherFeed = (): FeedMetadata => createBootstrapFeed('createChicagoWeatherFeed');
export const createCardanoFeed = (): FeedMetadata => createBootstrapFeed('createCardanoFeed');
export const createDogecoinFeed = (): FeedMetadata => createBootstrapFeed('createDogecoinFeed');
export const createLondonWeatherFeed = (): FeedMetadata => createBootstrapFeed('createLondonWeatherFeed');
export const createTokyoWeatherFeed = (): FeedMetadata => createBootstrapFeed('createTokyoWeatherFeed');
export const createBitcoinInterestFeed = (): FeedMetadata => createBootstrapFeed('createBitcoinInterestFeed');
export const createAIInterestFeed = (): FeedMetadata => createBootstrapFeed('createAIInterestFeed');
export const createManifoldFedRatesFeed = (): FeedMetadata => createBootstrapFeed('createManifoldFedRatesFeed');
export const createManifoldAIFeed = (): FeedMetadata => createBootstrapFeed('createManifoldAIFeed');
export const createManifoldElectionsFeed = (): FeedMetadata => createBootstrapFeed('createManifoldElectionsFeed');
export const createPolymarketElectionsFeed = (): FeedMetadata => createBootstrapFeed('createPolymarketElectionsFeed');
export const createPolymarketCryptoFeed = (): FeedMetadata => createBootstrapFeed('createPolymarketCryptoFeed');
export const createPolymarketGeopoliticalFeed = (): FeedMetadata => createBootstrapFeed('createPolymarketGeopoliticalFeed');
export const createBitcoinDevFeed = (): FeedMetadata => createBootstrapFeed('createBitcoinDevFeed');
export const createEthereumDevFeed = (): FeedMetadata => createBootstrapFeed('createEthereumDevFeed');
export const createCDCFluViewFeed = (): FeedMetadata => createBootstrapFeed('createCDCFluViewFeed');
export const createCDCCovidFeed = (): FeedMetadata => createBootstrapFeed('createCDCCovidFeed');
export const createCDCMortalityFeed = (): FeedMetadata => createBootstrapFeed('createCDCMortalityFeed');
export const createUSGSEarthquakesFeed = (): FeedMetadata => createBootstrapFeed('createUSGSEarthquakesFeed');
export const createUSGSDailyQuakesFeed = (): FeedMetadata => createBootstrapFeed('createUSGSDailyQuakesFeed');
export const createEPAAQINYCFeed = (): FeedMetadata => createBootstrapFeed('createEPAAQINYCFeed');
export const createEPAAQILAFeed = (): FeedMetadata => createBootstrapFeed('createEPAAQILAFeed');
export const createBLSUnemploymentFeed = (): FeedMetadata => createBootstrapFeed('createBLSUnemploymentFeed');
export const createBLSNonfarmFeed = (): FeedMetadata => createBootstrapFeed('createBLSNonfarmFeed');
export const createNOAAHeatingDaysFeed = (): FeedMetadata => createBootstrapFeed('createNOAAHeatingDaysFeed');
export const createNOAACoolingDaysFeed = (): FeedMetadata => createBootstrapFeed('createNOAACoolingDaysFeed');
export const createWorldBankGDPFeed = (): FeedMetadata => createBootstrapFeed('createWorldBankGDPFeed');
export const createWorldBankChinaGDPFeed = (): FeedMetadata => createBootstrapFeed('createWorldBankChinaGDPFeed');
export const createWorldBankInflationFeed = (): FeedMetadata => createBootstrapFeed('createWorldBankInflationFeed');
export const createEURUSDFeed = (): FeedMetadata => createBootstrapFeed('createEURUSDFeed');
export const createGBPUSDFeed = (): FeedMetadata => createBootstrapFeed('createGBPUSDFeed');
export const createJPYUSDFeed = (): FeedMetadata => createBootstrapFeed('createJPYUSDFeed');
export const createFearGreedFeed = (): FeedMetadata => createBootstrapFeed('createFearGreedFeed');
export const createDefiGlobalTVLFeed = (): FeedMetadata => createBootstrapFeed('createDefiGlobalTVLFeed');
export const createDefiEthereumTVLFeed = (): FeedMetadata => createBootstrapFeed('createDefiEthereumTVLFeed');
export const createNPMReactFeed = (): FeedMetadata => createBootstrapFeed('createNPMReactFeed');
export const createNPMTypeScriptFeed = (): FeedMetadata => createBootstrapFeed('createNPMTypeScriptFeed');
export const createNPMOpenAIFeed = (): FeedMetadata => createBootstrapFeed('createNPMOpenAIFeed');
export const createNYCOpenMeteoFeed = (): FeedMetadata => createBootstrapFeed('createNYCOpenMeteoFeed');
export const createNPMLangChainFeed = (): FeedMetadata => createBootstrapFeed('createNPMLangChainFeed');
export const createEthereumInterestFeed = (): FeedMetadata => createBootstrapFeed('createEthereumInterestFeed');
export const createBitcoinHashRateFeed = (): FeedMetadata => createBootstrapFeed('createBitcoinHashRateFeed');
export const createBitcoinTxCountFeed = (): FeedMetadata => createBootstrapFeed('createBitcoinTxCountFeed');
export const createBitcoinDifficultyFeed = (): FeedMetadata => createBootstrapFeed('createBitcoinDifficultyFeed');
export const createPyPITorchFeed = (): FeedMetadata => createBootstrapFeed('createPyPITorchFeed');
export const createPyPINumpyFeed = (): FeedMetadata => createBootstrapFeed('createPyPINumpyFeed');
export const createPyPIOpenAIFeed = (): FeedMetadata => createBootstrapFeed('createPyPIOpenAIFeed');
export const createArXivCSAIFeed = (): FeedMetadata => createBootstrapFeed('createArXivCSAIFeed');
export const createArXivCSLGFeed = (): FeedMetadata => createBootstrapFeed('createArXivCSLGFeed');
export const createMaunaLoaCO2Feed = (): FeedMetadata => createBootstrapFeed('createMaunaLoaCO2Feed');
export const createECBDepositRateFeed = (): FeedMetadata => createBootstrapFeed('createECBDepositRateFeed');
export const createECBEuribor3MFeed = (): FeedMetadata => createBootstrapFeed('createECBEuribor3MFeed');
export const createSolarActivityFeed = (): FeedMetadata => createBootstrapFeed('createSolarActivityFeed');
export const createHNBitcoinFeed = (): FeedMetadata => createBootstrapFeed('createHNBitcoinFeed');
export const createHNOpenAIFeed = (): FeedMetadata => createBootstrapFeed('createHNOpenAIFeed');
export const createHNRustFeed = (): FeedMetadata => createBootstrapFeed('createHNRustFeed');
export const createIMFUSGDPFeed = (): FeedMetadata => createBootstrapFeed('createIMFUSGDPFeed');
export const createIMFChinaGDPFeed = (): FeedMetadata => createBootstrapFeed('createIMFChinaGDPFeed');
export const createIMFWorldInflationFeed = (): FeedMetadata => createBootstrapFeed('createIMFWorldInflationFeed');
export const createCratesTokioFeed = (): FeedMetadata => createBootstrapFeed('createCratesTokioFeed');
export const createCratesSerDeFeed = (): FeedMetadata => createBootstrapFeed('createCratesSerDeFeed');
export const createSilverFeed = (): FeedMetadata => createBootstrapFeed('createSilverFeed');
export const createWTIOilYahooFeed = (): FeedMetadata => createBootstrapFeed('createWTIOilYahooFeed');
export const createSP500YahooFeed = (): FeedMetadata => createBootstrapFeed('createSP500YahooFeed');
export const createVIXFeed = (): FeedMetadata => createBootstrapFeed('createVIXFeed');
export const createEIASolarFeed = (): FeedMetadata => createBootstrapFeed('createEIASolarFeed');
export const createEIAWindFeed = (): FeedMetadata => createBootstrapFeed('createEIAWindFeed');
export const createEIACoalFeed = (): FeedMetadata => createBootstrapFeed('createEIACoalFeed');
export const createEIANaturalGasFeed = (): FeedMetadata => createBootstrapFeed('createEIANaturalGasFeed');
export const createEIANuclearFeed = (): FeedMetadata => createBootstrapFeed('createEIANuclearFeed');
export const createMaunaLoaCH4Feed = (): FeedMetadata => createBootstrapFeed('createMaunaLoaCH4Feed');
export const createMTASubwayFeed = (): FeedMetadata => createBootstrapFeed('createMTASubwayFeed');
export const createMTABusFeed = (): FeedMetadata => createBootstrapFeed('createMTABusFeed');
export const createKpIndexFeed = (): FeedMetadata => createBootstrapFeed('createKpIndexFeed');
export const createFAOWheatFeed = (): FeedMetadata => createBootstrapFeed('createFAOWheatFeed');
export const createFAOCoffeeFeed = (): FeedMetadata => createBootstrapFeed('createFAOCoffeeFeed');
export const createFAOCocaoFeed = (): FeedMetadata => createBootstrapFeed('createFAOCocaoFeed');

export function getBootstrapFeeds(): FeedMetadata[] {
  return (Object.keys(FEED_CATALOG) as BootstrapFeedKey[]).map(createBootstrapFeed);
}
export function getBootstrapFeedByName(name: string): FeedMetadata | undefined {
  return getBootstrapFeeds().find(feed => feed.name.toLowerCase().includes(name.toLowerCase()));
}
export function getBootstrapFeedsByCategory(category: FeedMetadata['category']): FeedMetadata[] {
  return getBootstrapFeeds().filter(feed => feed.category === category);
}
