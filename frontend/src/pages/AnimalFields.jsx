const inputs = [
    ['name', 'Animal Name', { required: true, maxLength: 100 }],
    ['species', 'Species', { required: true, maxLength: 50 }],
    ['breed', 'Breed', { maxLength: 100 }],
    ['age', 'Age (months)', { type: 'number', min: 0, max: 2147483647, step: 1, required: true }],
    ['color', 'Color', { maxLength: 80 }],
    ['location', 'Public location', { maxLength: 100 }],
    ['intakeWeightLb', 'Intake weight (lb)', { type: 'number', min: 0.01, max: 9999.99, step: 0.01 }],
    ['admissionDate', 'Admission date', { type: 'date', required: true }],
    ['photoUrl', 'Image URL', { type: 'url', maxLength: 2048 }]
];

export default function AnimalFields({ values, onChange }) {
    return (
        <>
            {inputs.map(([name, label, props]) => (
                <div key={name}>
                    <label htmlFor={`animal-${name}`}>{label}</label>
                    <input id={`animal-${name}`} name={name} value={values[name]} onChange={onChange} {...props} />
                </div>
            ))}
            <div>
                <label htmlFor="animal-gender">Gender</label>
                <select id="animal-gender" name="gender" value={values.gender} onChange={onChange}>
                    {['Male', 'Female', 'Unknown'].map((option) => <option key={option}>{option}</option>)}
                </select>
            </div>
            <div>
                <label htmlFor="animal-size">Size</label>
                <select id="animal-size" name="size" value={values.size} onChange={onChange}>
                    <option value="">Unspecified</option>
                    {['Small', 'Medium', 'Large'].map((option) => <option key={option}>{option}</option>)}
                </select>
            </div>
            <div>
                <label htmlFor="animal-description">Public description</label>
                <textarea id="animal-description" name="description" value={values.description} maxLength={2000} onChange={onChange} />
            </div>
        </>
    );
}
