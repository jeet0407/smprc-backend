import React from 'react';
import { View, Text } from '@react-pdf/renderer';
import { styles } from '../styles';

interface SignatureField {
  label: string;
  value: string;
}

interface SignatureBlockProps {
  title?: string;
  fields: SignatureField[];
}

export const SignatureBlock = ({
  title,
  fields,
}: SignatureBlockProps): React.ReactElement => {
  return (
    <View style={styles.signatureContainer} wrap={false}>
      {title && (
        <Text style={{ fontSize: 10, fontWeight: 'bold', marginBottom: 10 }}>
          {title}
        </Text>
      )}
      <View style={styles.signatureSpace} />
      {fields.map(
        (field: SignatureField, index: number): React.ReactElement => {
          return (
            <View key={index} style={{ marginBottom: 3 }}>
              <Text style={styles.signatureLabel}>
                {field.label}:{' '}
                <Text style={styles.signatureValue}>{field.value}</Text>
              </Text>
            </View>
          );
        },
      )}
    </View>
  );
};
