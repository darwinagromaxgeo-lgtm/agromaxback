import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { COMPANY_REPOSITORY, ICompanyRepository } from '../../domain/repositories/company.repository';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import axios from 'axios';
import { Model, Types } from 'mongoose';
import { BranchEntity } from '../../domain/entities/branch.entity';
import { DespatchGuideDoc, DespatchGuideDocument } from '../../infrastructure/database/mongodb/schemas/despatch-guide.schema';
import { CreateDespatchGuideDto } from '../dtos/despatch-guide/create-despatch-guide.dto';
import { sunatUnit } from './billing-calculation';

const FINAL = ['ACCEPTED', 'REJECTED', 'SIMULATED'];

/** Guías de remisión remitente por compra (motivo 02), emitidas con Greenter por el servicio de facturación. */
@Injectable()
export class DespatchGuideService {
  constructor(
    @InjectModel(DespatchGuideDocument.name) private readonly guides: Model<DespatchGuideDoc>,
    private readonly config: ConfigService,
    @Optional() @Inject(COMPANY_REPOSITORY) private readonly companies?: ICompanyRepository,
  ) {}

  /** The issuer's logo is sent with each request (not stored with the guide) so the PDF matches its branding. */
  private async issuerLogo(ruc: string): Promise<Record<string, string>> {
    try {
      const logo = await this.companies?.findLogo({ ruc });
      return logo ? { issuerLogo: logo } : {};
    } catch { return {}; }
  }

  private settings(branch?: BranchEntity) {
    const code = branch?.billingSeriesCode && /^[1-9A-Z]$/.test(branch.billingSeriesCode) ? branch.billingSeriesCode : '';
    const simulation = this.config.get('GREENTER_SIMULATION_ENABLED') === 'true';
    const production = !simulation && this.config.get('GREENTER_ENABLED') === 'true' && this.config.get('GREENTER_ENVIRONMENT') === 'production' && this.config.get('GREENTER_ALLOW_PRODUCTION') === 'true';
    return {
      url: String(this.config.get('GREENTER_SERVICE_URL') || '').replace(/\/+$/, ''),
      apiKey: String(this.config.get('GREENTER_API_KEY') || ''),
      issuerRuc: String(this.config.get('GREENTER_ISSUER_RUC') || ''),
      simulation, production,
      series: simulation ? 'TDEM' : this.config.get('GREENTER_BRANCH_NUMBERING') === 'true' ? (code ? `TAG${code}` : '') : String(this.config.get('GREENTER_SERIE_GUIA') || 'T001'),
      firstNumber: Math.max(1, Number(this.config.get('GREENTER_GUIA_NEXT_NUMBER')) || 1),
    };
  }

  private options(timeout = 15_000) {
    return { headers: { Authorization: `Bearer ${this.settings().apiKey}` }, timeout, maxRedirects: 0, maxContentLength: 12_000_000, maxBodyLength: 2_000_000, validateStatus: () => true };
  }

  async status(branch: BranchEntity) {
    const settings = this.settings(branch);
    const base = { ready: false, simulation: settings.simulation, series: settings.series, issuerRuc: settings.issuerRuc, issuerName: '', arrivalAddress: branch.address || '', arrivalUbigeo: branch.ubigeo || '', message: 'La emisión de guías de remisión todavía no está configurada.' };
    if (!settings.url || !settings.apiKey || !/^\d{11}$/.test(settings.issuerRuc)) return base;
    if (!/^T[A-Z0-9]{3}$/.test(settings.series)) return { ...base, message: 'Asigna un código de series a esta sucursal antes de emitir guías.' };
    if (!settings.simulation && !settings.production) return { ...base, message: 'Las guías de remisión se emiten solo con la facturación en producción habilitada.' };
    try {
      const response = await axios.get(`${settings.url}/api/agromax/capabilities`, this.options());
      const data = response.data;
      if (response.status !== 200 || data?.apiVersion !== 'agromax-1' || data.issuer?.ruc !== settings.issuerRuc) return { ...base, message: 'El servicio de facturación no respondió con el emisor esperado.' };
      const named = { ...base, issuerName: String(data.issuer.razonSocial || '') };
      if (settings.simulation) return data.despatchSimulationReady === true ? { ...named, ready: true, message: 'Modo de simulación: las guías no se envían a SUNAT ni tienen validez tributaria.' } : { ...named, message: 'El servicio de simulación todavía no admite guías de remisión.' };
      if (data.despatchReady !== true) return { ...named, message: data.despatchReasons ? 'Faltan las credenciales de API de SUNAT para guías de remisión (client_id y client_secret) en el servicio de facturación.' : 'El servicio de facturación necesita actualizarse para emitir guías de remisión.' };
      return { ...named, ready: true, message: 'Guías de remisión habilitadas. La aceptación se confirma con la respuesta de SUNAT.' };
    } catch {
      return { ...base, message: 'No se pudo comprobar la conexión con el servicio de facturación.' };
    }
  }

  /** Data the form starts from: supplier, related invoice and the goods of the purchase. */
  async prepare(purchaseId: string, branch: BranchEntity) {
    const purchase = await this.purchase(purchaseId, branch);
    const db = this.guides.db.db!;
    const ids = purchase.items.map((item: any) => item.product);
    const products = new Map((await db.collection('products').find({ _id: { $in: ids } }, { projection: { name: 1, unit: 1 } }).toArray()).map(product => [String(product._id), product]));
    const supplier = purchase.supplierId ? await db.collection('suppliers').findOne({ _id: purchase.supplierId }, { projection: { address: 1, businessName: 1 } }) : null;
    const quantities = new Map<string, number>();
    for (const item of [...purchase.items, ...(purchase.bonificationItems || [])]) quantities.set(String(item.product), (quantities.get(String(item.product)) || 0) + item.quantity);
    return {
      status: await this.status(branch),
      purchase: { id: String(purchase._id), supplier: purchase.supplier, supplierRuc: purchase.supplierRuc || '', document: this.related(purchase)?.nro || '', supplierAddress: supplier?.address ? String(supplier.address).trim() : '' },
      items: [...quantities].map(([productId, quantity]) => ({ productId, description: products.get(productId)?.name || 'Producto', unit: products.get(productId)?.unit || 'Unidad', quantity })),
      previous: (await this.guides.find({ purchase: purchase._id }).sort({ createdAt: -1 }).select('series number status createdAt').lean().exec()).map(guide => this.summary(guide)),
    };
  }

  private async purchase(purchaseId: string, branch: BranchEntity) {
    const purchase = await this.guides.db.db!.collection<any>('purchases').findOne({ _id: new Types.ObjectId(purchaseId), branch: new Types.ObjectId(branch.id) });
    if (!purchase) throw new NotFoundException('Compra no encontrada en la sucursal activa');
    return purchase;
  }

  private related(purchase: any) {
    const type = purchase.documentType === 'FACTURA' ? '01' : purchase.documentType === 'BOLETA' ? '03' : '';
    const series = String(purchase.documentSeries || '').toUpperCase(), number = String(purchase.documentNumber || '').replace(/^0+(?=\d)/, '');
    if (!type || !/^[FBE0-9][A-Z0-9]{3}$/.test(series) || !/^\d{1,8}$/.test(number) || !/^\d{11}$/.test(purchase.supplierRuc || '')) return null;
    return { tipo: type, nro: `${series}-${number}`, emisor: purchase.supplierRuc };
  }

  async create(dto: CreateDespatchGuideDto, branch: BranchEntity, userId?: string) {
    const settings = this.settings(branch);
    const status = await this.status(branch);
    if (!status.ready) throw new BadRequestException(status.message);
    const purchase = await this.purchase(dto.purchaseId, branch);
    if (!/^(10|15|16|17|20)\d{9}$/.test(purchase.supplierRuc || '')) throw new BadRequestException('La compra necesita el RUC del proveedor para emitir su guía');
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
    const light = dto.lightVehicle === true;
    const publicTransport = dto.transportMode === '01';
    if (publicTransport && !light && !dto.carrier) throw new BadRequestException('Indica el RUC y la razón social del transportista');
    if (publicTransport && dto.carrier?.ruc === settings.issuerRuc) throw new BadRequestException('El transportista no puede ser la misma empresa. Elige transporte privado');
    if (!publicTransport && !light && (!dto.vehiclePlate || !dto.drivers?.length)) throw new BadRequestException('En transporte privado indica la placa del vehículo y al menos un conductor');
    if (publicTransport && Boolean(dto.vehiclePlate) !== Boolean(dto.drivers?.length)) throw new BadRequestException('Para declarar el vehículo del transportista indica la placa y el conductor');
    const startDate = !publicTransport || dto.vehiclePlate ? dto.transferDate : undefined;
    const deliveryDate = publicTransport ? dto.carrierDeliveryDate : undefined;
    if ((!publicTransport || dto.vehiclePlate) && !startDate) throw new BadRequestException('Indica la fecha de inicio del traslado');
    if (startDate && startDate < today) throw new BadRequestException('El traslado no puede iniciar antes de hoy');
    if (publicTransport && !deliveryDate) throw new BadRequestException('Indica la fecha de entrega al transportista');
    if (deliveryDate && deliveryDate < today) throw new BadRequestException('La entrega al transportista no puede ser antes de hoy');
    for (const driver of dto.drivers || []) if (driver.documentType === '1' && !/^\d{8}$/.test(driver.documentNumber)) throw new BadRequestException('El DNI del conductor tiene 8 dígitos');
    const related = this.related(purchase);
    const arrival: Record<string, string> = { ubigeo: dto.arrival.ubigeo, direccion: dto.arrival.address.trim() };
    if (branch.sunatEstablishmentCode) { arrival.codLocal = branch.sunatEstablishmentCode; arrival.ruc = settings.issuerRuc; }
    const body = {
      emisorRuc: settings.issuerRuc, environment: settings.simulation ? 'simulation' : 'production', tipoDoc: '09',
      ...(dto.observation?.trim() ? { observacion: dto.observation.trim() } : {}),
      destinatario: { tipoDoc: '6', numDoc: settings.issuerRuc, rznSocial: status.issuerName },
      proveedor: { tipoDoc: '6', numDoc: purchase.supplierRuc, rznSocial: String(purchase.supplier).trim() },
      ...(related ? { documentosRelacionados: [related] } : {}),
      envio: {
        codTraslado: '02', modTraslado: dto.transportMode, pesoTotal: dto.grossWeight, undPesoTotal: dto.weightUnit,
        ...(startDate ? { fecTraslado: startDate } : {}), ...(deliveryDate ? { fecEntregaBienes: deliveryDate } : {}),
        ...(dto.packages ? { numBultos: dto.packages } : {}), ...(light ? { vehiculoM1L: true } : {}),
        partida: { ubigeo: dto.departure.ubigeo, direccion: dto.departure.address.trim() }, llegada: arrival,
        ...(publicTransport && dto.carrier ? { transportista: { tipoDoc: '6', numDoc: dto.carrier.ruc, rznSocial: dto.carrier.name.trim(), ...(dto.carrier.mtc ? { nroMtc: dto.carrier.mtc } : {}) } } : {}),
        ...(dto.vehiclePlate ? { vehiculo: { placa: dto.vehiclePlate } } : {}),
        ...(dto.drivers?.length ? { choferes: dto.drivers.map(driver => ({ tipoDoc: driver.documentType, nroDoc: driver.documentNumber, nombres: driver.firstName.trim(), apellidos: driver.lastName.trim(), licencia: driver.license })) } : {}),
      },
      items: dto.items.map((item, index) => ({ codigo: item.productId ? item.productId.slice(-8).toUpperCase() : `ITEM${index + 1}`, descripcion: item.description.trim(), unidad: sunatUnit(item.unit), cantidad: item.quantity })),
    };
    if (body.items.some(item => !item.descripcion)) throw new BadRequestException('Cada bien necesita una descripción');

    // The number is reserved and the guide is stored BEFORE the network call, so a lost answer never causes a blind resend.
    let guide: DespatchGuideDoc | undefined;
    for (let attempt = 0; attempt < 5 && !guide; attempt++) {
      const last = await this.guides.findOne({ issuerRuc: settings.issuerRuc, environment: body.environment, series: settings.series }).setOptions({ skipBranchScope: true }).sort({ number: -1 }).select('number').lean().exec();
      const number = Math.max(settings.firstNumber, (last?.number || 0) + 1);
      if (number > 99_999_999) throw new ConflictException('La serie de guías llegó a su límite');
      const issuedAt = new Date();
      const payload = { ...body, serie: settings.series, numero: String(number).padStart(8, '0'), fechaEmision: issuedAt.toISOString() };
      try {
        guide = await this.guides.create({ branch: new Types.ObjectId(branch.id), issuerRuc: settings.issuerRuc, environment: body.environment, series: settings.series, number, status: 'SENDING', reasonCode: '02',
          purchase: purchase._id, supplierName: body.proveedor.rznSocial, supplierRuc: body.proveedor.numDoc, relatedDocument: related?.nro, transferDate: deliveryDate ?? startDate, transportMode: dto.transportMode,
          payload, issuedAt, createdBy: userId ? new Types.ObjectId(userId) : undefined });
      } catch (error: any) { if (error?.code !== 11000) throw error; }
    }
    if (!guide) throw new ConflictException('No se pudo reservar el número de la guía. Intenta de nuevo');
    let result: Record<string, any>;
    try {
      const response = await axios.post(`${settings.url}/api/agromax/${settings.simulation ? 'simulate' : 'despatches/generate'}`, { ...guide.payload, ...(await this.issuerLogo(guide.issuerRuc)) }, this.options(90_000));
      result = response.status === 422 && typeof response.data?.error === 'string'
        ? { status: 'REJECTED', sunatDescription: `El servicio de facturación no aceptó los datos: ${response.data.error}` }
        : this.parse(response.data, guide);
    } catch { result = { status: 'UNKNOWN', sunatDescription: 'No se confirmó la respuesta. No se repetirá el envío automáticamente; consulta el estado.' }; }
    return this.detail(await this.guides.findByIdAndUpdate(guide._id, { $set: result }, { new: true }).lean().exec());
  }

  async check(id: string) {
    const guide = await this.guides.findById(id).lean().exec();
    if (!guide) throw new NotFoundException('Guía no encontrada');
    if (FINAL.includes(guide.status)) return this.detail(guide);
    const settings = this.settings();
    let result: Record<string, any> | undefined;
    try {
      const response = await axios.post(`${settings.url}/api/agromax/despatches/status`, { emisorRuc: guide.issuerRuc, environment: guide.environment, tipoDoc: '09', serie: guide.series, numero: String(guide.number).padStart(8, '0') }, this.options(60_000));
      if (response.status === 404) result = { status: 'UNKNOWN', sunatDescription: 'El servicio de facturación no tiene registro de esta guía. Revísala antes de emitir otra.' };
      else if (response.status === 200) { const parsed = this.parse(response.data, guide); if (parsed.status !== 'UNKNOWN' || guide.status !== 'PENDING') result = parsed; }
    } catch { /* keeps its current state; it can be queried again */ }
    return this.detail(result ? await this.guides.findByIdAndUpdate(guide._id, { $set: result }, { new: true }).lean().exec() : guide);
  }

  private parse(data: any, guide: Pick<DespatchGuideDocument, 'series' | 'number' | 'issuerRuc' | 'environment'>): Record<string, any> {
    const unknown = { status: 'UNKNOWN', sunatDescription: 'La respuesta no permite confirmar el resultado. Consulta el estado antes de emitir otra guía.' };
    if (!data || data.invoiceNumber !== `${guide.series}-${String(guide.number).padStart(8, '0')}` || data.emisorRuc !== guide.issuerRuc || data.environment !== guide.environment) return unknown;
    const code = data.sunatResponse?.code == null ? undefined : String(data.sunatResponse.code).slice(0, 80);
    const status = data.status === 'SIMULATED' && data.simulation === true && guide.environment === 'simulation' ? 'SIMULATED'
      : data.status === 'ACCEPTED' && code === '0' ? 'ACCEPTED' : data.status === 'REJECTED' ? 'REJECTED'
      : data.status === 'PENDING' && typeof data.ticket === 'string' && data.ticket ? 'PENDING' : data.status === 'UNKNOWN' ? 'UNKNOWN' : '';
    if (!status) return unknown;
    const result: Record<string, any> = { status, sunatCode: code, sunatDescription: String(data.sunatResponse?.description || data.description || '').slice(0, 1000) };
    if (typeof data.ticket === 'string' && data.ticket) result.ticket = data.ticket.slice(0, 200);
    for (const [field, start] of [['pdfBase64', '%PDF-'], ['xmlBase64', '<'], ['cdrBase64', 'PK']] as const) {
      const value = data[field];
      if (typeof value !== 'string' || !value || value.length > 3_000_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) continue;
      if (Buffer.from(value, 'base64').toString('latin1').trimStart().startsWith(start)) result[field] = value;
    }
    return result;
  }

  async list(page = 1, limit = 20, purchaseId?: string) {
    const size = Math.min(100, Math.max(1, Number(limit) || 20)), current = Math.max(1, Number(page) || 1);
    const filter = purchaseId ? { purchase: new Types.ObjectId(purchaseId) } : {};
    const [data, total] = await Promise.all([
      this.guides.find(filter).sort({ createdAt: -1 }).skip((current - 1) * size).limit(size).select('-payload -pdfBase64 -xmlBase64 -cdrBase64').lean().exec(),
      this.guides.countDocuments(filter).exec(),
    ]);
    return { data: data.map(guide => this.summary(guide)), total, page: current, limit: size };
  }

  async get(id: string) {
    const guide = await this.guides.findById(id).lean().exec();
    if (!guide) throw new NotFoundException('Guía no encontrada');
    return this.detail(guide);
  }

  private summary(guide: any) {
    return { id: String(guide._id), number: `${guide.series}-${String(guide.number).padStart(8, '0')}`, status: guide.status, environment: guide.environment, purchaseId: guide.purchase ? String(guide.purchase) : undefined,
      supplierName: guide.supplierName, supplierRuc: guide.supplierRuc, relatedDocument: guide.relatedDocument, transferDate: guide.transferDate, transportMode: guide.transportMode,
      sunatCode: guide.sunatCode, sunatDescription: guide.sunatDescription, issuedAt: guide.issuedAt, createdAt: guide.createdAt };
  }

  private detail(guide: any) {
    if (!guide) throw new NotFoundException('Guía no encontrada');
    return { ...this.summary(guide), payload: guide.payload, pdfBase64: guide.pdfBase64, xmlBase64: guide.xmlBase64, cdrBase64: guide.cdrBase64 };
  }
}
