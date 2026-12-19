import { Schema, type HydratedDocument } from 'mongoose';
import { getOrCreateModel } from './_helpers';

export interface IIntegrationOauthState {
  _id: string;
  state: string;
  merchantId: string;
  userId: string;
  key: string;
  verifierSealed: string;
  returnTo: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type IntegrationOauthState = HydratedDocument<IIntegrationOauthState>;

const schema = new Schema<IIntegrationOauthState>(
  {
    _id: { type: String, required: true },
    merchantId: { type: String, required: true },
    userId: { type: String, required: true },
    key: { type: String, required: true },
    verifierSealed: { type: String, required: true },
    returnTo: { type: String, required: true, default: 'integrations' },
    expiresAt: { type: Date, required: true },
  },
  {
    collection: 'integration_oauth_states',
    timestamps: true,
    id: false,
    toJSON: {
      virtuals: true,
      transform: (_doc: unknown, ret: Record<string, unknown>) => {
        ret.state = ret._id;
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

schema
  .virtual('state')
  .get(function (this: { _id: string }) {
    return this._id;
  })
  .set(function (this: { _id: string }, v: string) {
    this._id = v;
  });

schema.pre(['find', 'findOne', 'findOneAndDelete', 'deleteOne', 'deleteMany'], function () {
  const f = this.getFilter();
  if ('state' in f && !('_id' in f)) {
    f._id = f.state;
    delete f.state;
  }
});

export const IntegrationOauthState = getOrCreateModel<IIntegrationOauthState>('IntegrationOauthState', schema);
