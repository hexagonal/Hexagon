import Foundations.Signatures.Examples
namespace Short.Tests
open Examples Print

-- Two completions of a requirement-only row. The value interface is
-- identical. The target and the availability of ordinary structural
-- equality differ because only one completion contains a callback.
def noneRow : Row := fun _ => none
def txt : Ground := .atom "String"
def callback : Ground := .arrow txt txt
def badRow := put "run" callback noneRow

def scope (fields : Row) (x : Key) : Den x.1 :=
  match x with
  | (.value,_) => txt
  | (.row,_) => fields
  | (.tail,_) => []

def ghost : Header := ⟨.stop,.atom "Bool",[⟨.record (row "s"),"Eq"⟩]⟩
def policy : Ground → String → Prop
  | .record r,"Eq" => r "run" ≠ some callback
  | _,_ => True

theorem ghostRisk :
    bound [] ghost = false ∧
    sameFace (scope noneRow) (scope badRow) ghost ∧
    permits policy (scope noneRow) ghost ∧ ¬ permits policy (scope badRow) ghost := by
  refine ⟨by simp [bound,ghost,ordinaryArgs,mentioned,face,names,row,productOrVar],⟨rfl,rfl⟩,⟨⟨trivial,trivial⟩,?_⟩,?_⟩
  · intro w m
    obtain rfl := List.mem_singleton.mp m
    exact ⟨trivial,fun h => nomatch h⟩
  · intro h
    exact (h.2 _ (List.mem_singleton_self _)).2 rfl

-- A field in the whole target restricts a shared row even when it
-- is absent from every argument. An additional lack in the parameter
-- is redundant exactly in this example.
def price : Header := ⟨.cons (.record (row "r")) .stop,.atom "Bool",
    [⟨.record (.field "total" (.atom "Dec") (row "r")),"Eq"⟩]⟩
def priceNo := {price with args := .cons (.record (.lacks "total" (row "r"))) .stop}

theorem impliedNo (e : Env) (p : Ground → String → Prop) :
    permits p e price ↔ permits p e priceNo := by
  simp [permits,price,priceNo,row,fits,legal,inst]

theorem collision :
    bound [] price = true ∧
    fits (scope (put "total" txt noneRow)) price ∧
    ¬ permits (fun _ _ => True) (scope (put "total" txt noneRow)) price := by
  refine ⟨by simp [bound,price,ordinaryArgs,mentioned,face,names,row,productOrVar,coherent],⟨⟨trivial,trivial⟩,trivial⟩,?_⟩
  intro h
  exact absurd (h.2 _ (List.mem_singleton_self _)).1.2.2 (by
    change some txt ≠ none
    simp)

theorem overwriteLosesInfo :
    put "total" txt noneRow = put "total" txt (put "total" callback noneRow) ∧
    noneRow ≠ put "total" callback noneRow := by
  constructor
  · funext k; by_cases h : k = "total" <;> simp [put,h]
  · intro h
    have bad : (none : Option Ground) = some callback := congrFun h "total"
    contradiction

-- When a name is already in scope, dropping an explicit *shadowing*
-- binder would silently tie the local type to the outer one.
def captured : Header := ⟨.cons (v "a") .stop,v "a",[]⟩
def key : Key := (.value,"a")
def flag : Ground := .atom "Bool"
def boolEnv (x : Key) : Den x.1 := if eq : x = key then eq.symm ▸ flag else scope noneRow x

theorem captureRisk :
    keys [key] captured = [] ∧
    instanceOf (scope noneRow) [key] policy captured [flag] flag [] ∧
    ¬ instanceOf (scope noneRow) [] policy captured [flag] flag [] := by
  refine ⟨by decide +kernel,⟨boolEnv,?_,⟨⟨⟨trivial,trivial⟩,trivial⟩,by simp [captured]⟩,rfl,rfl,rfl⟩,?_⟩
  · intro i h
    simp at h; simp [boolEnv,h]
  · rintro ⟨e,same,_,_,r,_⟩
    have bad : txt = flag := (same key (by simp)).symm.trans r
    exact absurd (Ground.atom.inj bad) (by decide)
end Short.Tests
