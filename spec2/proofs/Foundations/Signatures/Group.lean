import Foundations.Signatures.Headers
namespace Authority.Group
open Short

-- One elected shared namespace on the head. A member-local variable
-- belongs to its own declaration even if the same name is used elsewhere.
def shared (bare : List Key) (qs : List Want) :=
  distinct (bare ++ qs.flatMap fun w => names w.target)

def identify (common : List Key) (memberId : Nat) (k : Key) : Option Nat × Key :=
  (if k ∈ common then none else some memberId,k)

theorem identity (common : List Key) (i j : Nat) (a b : Key) :
    identify common i a = identify common j b ↔ a = b ∧ (i = j ∨ a ∈ common) := by
  simp only [identify,Prod.mk.injEq]
  by_cases h : a = b
  · subst b
    by_cases m : a ∈ common <;> simp [m]
  · simp [h]

-- For the scope check, the independent variables of a whole target
-- must all be determined at one and the same member. The header has
-- already been checked for lexical identity and ordinary types.
def receives (fixed : List Key) (h : Header) (w : Want) : Bool :=
  (names w.target).all fun k => decide (k ∈ fixed ++ face h)

theorem receivesIff (fixed : List Key) (h : Header) (w : Want) :
    receives fixed h w = true ↔ names w.target ⊆ fixed ++ face h := by
  simp [receives,List.subset_def]

def attach (fixed : List Key) (h : Header) (ws : List Want) : Header :=
  {h with wants := ws.filter (receives fixed h)}

theorem knows (fixed : List Key) (h : Header) (ws : List Want)
    (args : ordinaryArgs h.args = true) (co : coherent (fixed ++ face h) = true)
    (types : ∀ w ∈ ws, productOrVar w.target = true) :
    bound fixed (attach fixed h ws) = true := by
  simp only [bound,Bool.and_eq_true,List.all_eq_true]
  refine ⟨⟨⟨args,?_⟩,co⟩,?_⟩
  · intro w m
    exact types w (List.mem_filter.mp m).1
  · intro k m
    obtain ⟨w,m,n⟩ := List.mem_flatMap.mp m
    exact decide_eq_true ((receivesIff fixed h w).mp (List.mem_filter.mp m).2 n)

-- Same caller assignments yield exactly the same whole targets.
theorem stable (fixed : List Key) (h : Header) (ws : List Want)
    (args : ordinaryArgs h.args = true) (co : coherent (fixed ++ face h) = true)
    (types : ∀ w ∈ ws, productOrVar w.target = true)
    (x y : Env) (outer : agree x y fixed) (hx : fits x h) (hy : fits y h)
    (e : sameFace x y h) (p : Ground → String → Prop) :
    let f := attach fixed h ws
    targets x f = targets y f ∧ (permits p x f ↔ permits p y f) :=
  whole (knows fixed h ws args co types) outer hx hy e p

def covered (fixed : List Key) (hs : List Header) (ws : List Want) :=
  ws.all fun w => hs.any fun h => receives fixed h w

theorem noLost (fixed : List Key) (hs : List Header) (ws : List Want) :
    covered fixed hs ws = true ↔
      ∀ w ∈ ws, ∃ h ∈ hs, w ∈ (attach fixed h ws).wants := by
  simp only [covered,List.all_eq_true,List.any_eq_true,attach,List.mem_filter]
  constructor
  · intro q w m
    obtain ⟨h,n,t⟩ := q w m
    exact ⟨h,n,m,t⟩
  · rintro q w m
    obtain ⟨h,n,_,t⟩ := q w m
    exact ⟨h,n,t⟩

def a : Ty .value := .var .value "a"
def r : Ty .row := .var .row "r"
def left : Header := ⟨.cons a .stop,.atom "Bool",[]⟩
def right : Header := ⟨.cons (.record r) .stop,.atom "Bool",[]⟩
def both : Header := ⟨.cons a (.cons (.record (.lacks "total" r)) .stop),.atom "Bool",[]⟩
def priced : Want := ⟨.record (.field "total" a r),"Eq"⟩

theorem splitFails :
    (∀ k ∈ names priced.target, ∃ h ∈ [left,right], k ∈ face h) ∧
    covered [] [left,right] [priced] = false ∧ covered [] [left,right,both] [priced] = true := by
  constructor
  · intro k m
    simp [priced,names,a,r] at m
    rcases m with e | e <;> subst k
    · exact ⟨left,by simp,by simp [left,face,names,a]⟩
    · exact ⟨right,by simp,by simp [right,face,names,r]⟩
  · decide +kernel
#guard identify [] 0 (.row,"r") != identify [] 1 (.row,"r")
#guard identify [(.row,"r")] 0 (.row,"r") == identify [(.row,"r")] 1 (.row,"r")
#guard identify (shared [] [priced]) 0 (.value,"a") == identify (shared [] [priced]) 1 (.value,"a")
#guard !coherent [(.row,"r"),(.tail,"r")]
end Authority.Group
