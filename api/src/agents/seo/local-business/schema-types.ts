/**
 * Types below LocalBusiness and Organization on schema.org (full hierarchy,
 * December 2026). A business should use the most specific type that fits.
 */
const LOCAL_BUSINESS_TYPES = new Set(
  `LocalBusiness AccountingService AdultEntertainment AmusementPark AnimalShelter
  ArchiveOrganization ArtGallery Attorney Audiology AutoBodyShop AutoDealer
  AutoPartsStore AutoRental AutoRepair AutoWash AutomatedTeller AutomotiveBusiness
  Bakery BankOrCreditUnion BarOrPub BeautySalon BedAndBreakfast BikeStore BookStore
  BowlingAlley Brewery CafeOrCoffeeShop Campground Casino ChildCare ClothingStore
  ComedyClub CommunityHealth ComputerStore ConvenienceStore CovidTestingFacility
  DaySpa Dentist DepartmentStore Dermatology DietNutrition Distillery
  DryCleaningOrLaundry Electrician ElectronicsStore Emergency EmergencyService
  EmploymentAgency EntertainmentBusiness ExerciseGym FastFoodRestaurant
  FinancialService FireStation Florist FoodEstablishment FurnitureStore GardenStore
  GasStation GeneralContractor Geriatric GolfCourse GovernmentOffice GroceryStore
  Gynecologic HVACBusiness HairSalon HardwareStore HealthAndBeautyBusiness HealthClub
  HobbyShop HomeAndConstructionBusiness HomeGoodsStore Hospital Hostel Hotel
  HousePainter IceCreamShop IndividualPhysician InsuranceAgency InternetCafe
  JewelryStore LegalService Library LiquorStore Locksmith LodgingBusiness
  MedicalBusiness MedicalClinic MensClothingStore Midwifery MobilePhoneStore Motel
  MotorcycleDealer MotorcycleRepair MovieRentalStore MovieTheater MovingCompany
  MusicStore NailSalon NightClub Notary Nursing Obstetric OfficeEquipmentStore
  Oncologic Ophthalmology Optician Optometric Otolaryngologic OutletStore PawnShop
  Pediatric PetStore Pharmacy Physician PhysiciansOffice Physiotherapy PlasticSurgery
  Plumber Podiatric PoliceStation PostOffice PrimaryCare ProfessionalService
  Psychiatric PublicHealth PublicSwimmingPool RadioStation RealEstateAgent
  RecyclingCenter Resort Restaurant RoofingContractor SelfStorage ShoeStore
  ShoppingCenter SkiResort SportingGoodsStore SportsActivityLocation SportsClub
  StadiumOrArena Store TattooParlor TelevisionStation TennisComplex TireShop
  TouristInformationCenter ToyStore TravelAgency VacationRental WholesaleStore
  Winery`.split(/\s+/),
);

const OTHER_ORGANIZATION_TYPES = new Set(
  `Organization Airline CollegeOrUniversity Consortium Cooperative Corporation
  DanceGroup DiagnosticLab EducationalOrganization ElementarySchool FundingAgency
  FundingScheme GovernmentOrganization HighSchool LibrarySystem MedicalOrganization
  MiddleSchool MusicGroup NGO NewsMediaOrganization OnlineBusiness OnlineMarketplace
  OnlineStore PerformingGroup PoliticalParty Preschool Project ResearchOrganization
  ResearchProject School SearchRescueOrganization SportsOrganization SportsTeam
  TheaterGroup VeterinaryCare WorkersUnion`.split(/\s+/),
);

export function isLocalBusinessType(type: string): boolean {
  return LOCAL_BUSINESS_TYPES.has(type);
}

/** Organization and everything below it, local businesses included. */
export function isOrganizationType(type: string): boolean {
  return OTHER_ORGANIZATION_TYPES.has(type) || isLocalBusinessType(type);
}

/** Every value of `@type`, without the `https://schema.org/` some sites write. */
export function typesOf(node: Record<string, unknown>): string[] {
  const value = node['@type'];
  return (Array.isArray(value) ? value : [value])
    .filter((type): type is string => typeof type === 'string')
    .map((type) => type.trim().replace(/^(https?:\/\/schema\.org\/|schema:)/i, ''))
    .filter((type) => type !== '');
}
