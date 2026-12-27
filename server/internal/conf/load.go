package conf

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/reflect/protoreflect"
	"gopkg.in/yaml.v3"
)

// LoadBootstrap reads one startup snapshot. A directory names config.yaml only;
// sibling examples and database role files are not configuration layers.
func LoadBootstrap(path string) (*Bootstrap, string, error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, "", err
	}
	if info.IsDir() {
		path = filepath.Join(path, "config.yaml")
	}
	cfg := new(Bootstrap)
	if err := readLayer(path, cfg); err != nil {
		return nil, "", err
	}
	ext := filepath.Ext(path)
	if ext == "" || strings.HasSuffix(path, ".local"+ext) {
		return cfg, "", nil
	}
	local := strings.TrimSuffix(path, ext) + ".local" + ext
	if _, err := os.Lstat(local); errors.Is(err, os.ErrNotExist) {
		return cfg, "", nil
	} else if err != nil {
		return nil, "", err
	}
	// A blank local DSN has always meant "use the base target" for maintenance commands.
	baseDSN := cfg.GetData().GetPostgres().GetDsn()
	if err := readLayer(local, cfg); err != nil {
		return nil, "", err
	}
	if pg := cfg.GetData().GetPostgres(); pg != nil && strings.TrimSpace(pg.Dsn) == "" {
		pg.Dsn = baseDSN
	}
	return cfg, local, nil
}

func readLayer(path string, cfg *Bootstrap) error {
	info, err := os.Stat(path)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("%s: configuration must be a regular file", path)
	}
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	decoder := yaml.NewDecoder(file)
	var doc yaml.Node
	// Parser errors and raw values can contain credentials, even before logging is configured.
	valid := decoder.Decode(&doc) == nil && len(doc.Content) == 1 && decoder.Decode(new(yaml.Node)) == io.EOF
	closeErr := file.Close()
	if !valid {
		return fmt.Errorf("%s: expected a single valid YAML document", path)
	}
	if closeErr != nil {
		return closeErr
	}
	if err := applyFields(doc.Content[0], cfg.ProtoReflect()); err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	return nil
}

// Apply only keys present in this layer. proto.Merge would lose explicit false, 0
// and empty strings. Only schema names and source positions enter error messages.
func applyFields(node *yaml.Node, target protoreflect.Message) error {
	if node.Kind != yaml.MappingNode {
		return fmt.Errorf("line %d: expected a mapping", node.Line)
	}
	fields := target.Descriptor().Fields()
	seen := make(map[protoreflect.FieldNumber]bool)
	for i := 0; i < len(node.Content); i += 2 {
		key, value := node.Content[i], node.Content[i+1]
		field := fields.ByJSONName(key.Value)
		if field == nil || key.Kind != yaml.ScalarNode || key.Tag != "!!str" {
			return fmt.Errorf("line %d: unknown field in %s", key.Line, target.Descriptor().FullName())
		}
		if seen[field.Number()] {
			return fmt.Errorf("line %d: duplicate field %s", key.Line, field.FullName())
		}
		seen[field.Number()] = true
		if field.Message() != nil && field.Message().FullName() != "google.protobuf.Duration" {
			if err := applyFields(value, target.Mutable(field).Message()); err != nil {
				return err
			}
			continue
		}
		var scalar any
		if value.Kind != yaml.ScalarNode || !scalarTagMatches(field.Kind(), value.Tag) || value.Decode(&scalar) != nil {
			return fmt.Errorf("line %d: expected a value for %s", key.Line, field.FullName())
		}
		// Protobuf owns numeric ranges, well-known duration syntax and scalar types.
		raw, err := json.Marshal(map[string]any{field.JSONName(): scalar})
		parsed := target.New()
		if err != nil || protojson.Unmarshal(raw, parsed.Interface()) != nil {
			return fmt.Errorf("line %d: invalid value for %s", key.Line, field.FullName())
		}
		target.Set(field, parsed.Get(field))
	}
	return nil
}

// Avoid YAML timestamp/binary conversions and protobuf's numeric-string coercion.
func scalarTagMatches(kind protoreflect.Kind, tag string) bool {
	switch kind {
	case protoreflect.StringKind, protoreflect.MessageKind: // Duration
		return tag == "!!str"
	case protoreflect.BoolKind:
		return tag == "!!bool"
	case protoreflect.Int32Kind:
		return tag == "!!int"
	case protoreflect.DoubleKind:
		return tag == "!!float" || tag == "!!int"
	default:
		return false
	}
}
