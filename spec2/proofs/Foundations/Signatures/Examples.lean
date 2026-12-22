import Foundations.Signatures.Signature
namespace Short.Examples
open Print Tok

-- A small scanner solely for the concrete ASCII examples. Arrows and
-- ellipses remain whole tokens. Unqualified Option and Vector are unary.
def classify : String → Tok
  | "let" => kwLet
  | "=" => equals
  | "Unit" => unit
  | "..." => dots
  | "(" => lp
  | ")" => rp
  | "{" => lb
  | "}" => rb
  | ":" => colon
  | "," => comma
  | "->" => arr
  | "<" => lt
  | ">" => gt
  | "Option" => unary "Option"
  | "Vector" => unary "Vector"
  | s => if s.toList.head?.any Char.isUpper then cap s else low s

def tokens (s : String) : Stream :=
  let s := s.replace "->" " ARROW "
  let s := ["...", "(", ")", "{", "}", ":", ",", "<", ">", "="].foldl
    (fun t p => t.replace p (" " ++ p ++ " ")) s
  ((s.splitOn " ").filter (· != "")).map fun t => if t == "ARROW" then arr else classify t

def check (s : String) (outer : List Key := []) := reconstruct outer (tokens s)
def v (n : String) := Ty.var .value n
def row (n : String) := Ty.var .row n
def tail (n : String) := Ty.var .tail n

def dataText :=
  "let sameData<{ ...r }: Eq>(p: { onClick: a, ...r }, q: { onClick: b, ...r }): Bool ="
def settingsText :=
  "let sameSettings<{ onClick: Option(Unit), ...r }: Eq>(p: { onClick: a, ...r }, q: { onClick: b, ...r }): Bool ="
def ins : Params :=
  [("p",.record (.field "onClick" (v "a") (row "r"))),
   ("q",.record (.field "onClick" (v "b") (row "r")))]
def sameData : Decl := ⟨"sameData",[⟨.record (row "r"),"Eq"⟩],ins,.atom "Bool"⟩
def settings : Decl := ⟨"sameSettings",
  [⟨.record (.field "onClick" (.app "Option" (.tuple .stop)) (row "r")),"Eq"⟩],ins,.atom "Bool"⟩
def reconstructed : List Key := [(.value,"a"),(.row,"r"),(.value,"b")]
def longer : List Key := [(.value,"a"),(.value,"b"),(.row,"r")]

#guard tokens dataText == emit sameData
#guard tokens settingsText == emit settings
#guard check dataText == some (reconstructed,sameData,[])
#guard check settingsText == some (reconstructed,settings,[])
#guard check (settingsText ++ " keep") == some (reconstructed,settings,[low "keep"])
#guard check dataText [(.row,"r")] == some ([(.value,"a"),(.value,"b")],sameData,[])
#guard (check dataText [(.tail,"r")]).isNone

theorem explicitNames : Explicit [] sameData.header longer := by
  have p : longer.Perm (keys [] sameData.header) := by
    change longer.Perm reconstructed
    exact List.Perm.cons _ (List.Perm.swap ..)
  exact ⟨by decide,fun k => p.mem_iff.trans (keyMem ..)⟩

theorem sameDataScheme (base : Env) (policy : Ground → String → Prop) (a r g) :
    instanceOf base longer policy sameData.header a r g ↔
    instanceOf base reconstructed policy sameData.header a r g :=
  exactInstances explicitNames base policy a r g

def signatureKeys (s : String) := (check s).map (fun t => t.1)
def passes (s : String) := (check s).isSome
#guard signatureKeys "let first(t: (a, ...r)): a =" == some [(.value,"a"),(.tail,"r")]
#guard signatureKeys "let give(): a =" == some [(.value,"a")]
#guard signatureKeys "let self<a: Eq>(x: a): Bool =" == some [(.value,"a")]
#guard signatureKeys "let compare<(a, ...r): Ord>(x: (a, ...r), y: (a, ...r)): Bool =" ==
  some [(.value,"a"),(.tail,"r")]
#guard signatureKeys "let one<(a,): Show>(t: (a,)): String =" == some [(.value,"a")]
#guard signatureKeys "let fields<{ ...r }: Eq>(x: { r: a, ...r }): Bool =" ==
  some [(.value,"a"),(.row,"r")]
#guard passes "let two<(a, b): Ord>(x: (a, b)): Bool ="
#guard passes "let fixedKey<{ name: a }: Eq>(x: { name: a }): Bool ="
#guard !(passes "let illegal<(): Eq>(): Bool =")
#guard passes "let both<a: Eq, { ...r }: Show, (a, ...s): Ord>(x: { f: a, ...r }, t: (a, ...s)): Bool ="
#guard passes "let nested<{ k: (a, ...s), ...r }: Eq>(v: Vector({ k: (a, ...s), ...r })): Bool ="
#guard passes "let transform<{ ...r }: Show>(f: ({ ...r } -> Bool)): Bool ="
#guard passes "let priced<{ total: Dec, ...r }: Eq>(x: { no total, ...r }): Bool ="
#guard passes "let keyword<{ no: a, ...r }: Eq>(x: { no: a, ...r }): Bool ="
#guard !(passes "let typo<{ ...s }: Eq>(x: { ...r }): Bool =")
#guard !(passes "let lost<a: Eq>(x: Bool): Bool =")
#guard !(passes "let leak<{ onClick: Option(b), ...r }: Eq>(x: { ...r }): Bool =")
#guard !(passes "let mix<{ ...r }: Eq>(x: (...r)): Bool =")
#guard !(passes "let mix(x: { r: r, ...r }): Bool =")
#guard !(passes "let clash(x: { ...r }, y: (a, ...r)): Bool =")
#guard !(passes "let tail<...r: Eq>(x: { ...r }): Bool =")
#guard !(passes "let broken<(...r, a): Eq>(x: (a, ...r)): Bool =")
#guard !(passes "let both<a, b, ...r, { ...r }: Eq>(p: { x: a, ...r }, q: { x: b, ...r }): Bool =")
#guard !(passes "let nominal<Vector(a): Eq>(x: Vector(a)): Bool =")
-- (a,) -> b takes a single a. ((a,),) -> b takes one singleton.
def useScalar : Decl := ⟨"f",[],[("g",.arrow (v "a") (v "b"))],v "b"⟩
def useTuple : Decl := ⟨"f",[],[("g",.arrow (.tuple (.cons (v "a") .stop)) (v "b"))],v "b"⟩
#guard emit useScalar == tokens "let f(g: ((a,) -> b)): b ="
#guard emit useTuple == tokens "let f(g: (((a,),) -> b)): b ="
#guard !(passes "let f(g: ((...r) -> b)): b =")
#guard passes "let f(g: (((...r),) -> b)): b ="
end Short.Examples
