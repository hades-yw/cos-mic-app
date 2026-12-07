import { createEventSchema, updateEventSchema } from './events.service.js';

describe('updateEventSchema', () => {
  it('leaves out anything the caller did not send', () => {
    // Changing one field must not reset refunds, fees or limits to their defaults.
    expect(updateEventSchema.parse({ status: 'live' })).toEqual({ status: 'live' });
    expect(updateEventSchema.parse({})).toEqual({});
  });

  it('still validates what is sent', () => {
    expect(() => updateEventSchema.parse({ maxOpenOrders: 0 })).toThrow();
    expect(() => updateEventSchema.parse({ crowdLevel: 'huge' })).toThrow();
  });
});

describe('createEventSchema', () => {
  it('fills in defaults for a new event', () => {
    const e = createEventSchema.parse({
      organizerId: '5f0d9c3e-8b1a-4c7e-9a52-2d6f4e8b1c3a',
      name: 'X',
      dateStart: '2027-01-01',
      dateEnd: '2027-01-02',
      currency: 'MYR',
    });
    expect(e.refundable).toBe(false);
    expect(e.crowdLevel).toBe('normal');
    expect(e.maxOpenOrders).toBe(3);
  });
});
